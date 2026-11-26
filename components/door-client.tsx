"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CheckinCountdown } from "@/components/checkin-countdown";
import { CheckInScanner } from "@/components/checkin-scanner";
import {
  decideCheckin,
  formatCodeForTyping,
  normaliseCode,
  type DoorTicket,
} from "@/lib/checkin-decision";
import type { ScanResult } from "@/lib/checkin-types";
import { formatWhen } from "@/lib/datetime";
import { listScans, loadBundle, saveBundle, saveScan } from "@/lib/door-storage";
import { syncQueuedScans } from "@/lib/door-sync";
import type { DoorSyncOutcome, StoredBundle } from "@/lib/door-types";
import { offlineSessionEnd, offlineSessionOpen } from "@/lib/door-session";
import { verifyEnvelope } from "@/lib/door-verify";

type Props = {
  eventId: string;
};

type Phase = "loading" | "ready" | "missing";

type LocalUse = { at: string; by: string };

type SyncState =
  | { state: "idle" }
  | { state: "syncing" }
  | { state: "error"; message: string }
  | { state: "done"; at: string; synced: number; refused: number };

const ACCEPTED = "scan-result scan-accepted";

// A phone that comes back onto a network is not always told so, and a captive
// portal answers before the server does. The queue is checked on a timer as
// well as on the `online` event so an evening's scans cannot sit there because
// the browser never announced the connection.
const SYNC_INTERVAL_MS = 30_000;

// While the phone has a connection the bundle is fetched again on this beat, so
// the door is not left holding tickets from the start of the shift and the
// offline session is measured from a recent contact rather than an old visit.
const BUNDLE_REFRESH_MS = 5 * 60 * 1000;

// A request made on a phone with no usable connection can sit pending for a
// minute or more before the browser gives up. The door has the tickets on the
// device, so it stops waiting long before that.
const BUNDLE_FETCH_TIMEOUT_MS = 10_000;

// The last moment the phone actually reached the server. Kept per event so a
// reload while offline still knows when the hour started.
function lastContactKey(eventId: string) {
  return `door-last-contact:${eventId}`;
}

// The door works from a signed bundle kept in IndexedDB. When it has a
// connection it also refreshes that bundle; when it does not, the decision is
// made here with the same lib/checkin-decision function the server uses. The
// scans are queued on the device for a later sync.
export function DoorClient({ eventId }: Props) {
  const [bundle, setBundle] = useState<StoredBundle | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [saved, setSaved] = useState(0);
  const [online, setOnline] = useState(true);
  const [code, setCode] = useState("");
  const [sync, setSync] = useState<SyncState>({ state: "idle" });
  // Re-read with the sync timer so the offline session line stays right even
  // when nothing else on the page has changed.
  const [now, setNow] = useState(() => Date.now());
  // The last real contact with the server, not just the last time a bundle was
  // written: a successful sync counts too, so an online door never looks stale.
  const [lastContact, setLastContact] = useState<string | null>(null);
  const lastContactRef = useRef(0);
  const refreshRef = useRef<() => void>(() => {});
  const [conflicts, setConflicts] = useState<DoorSyncOutcome[]>([]);
  const flushing = useRef(false);
  // The load effect runs once per event; the queue is sent from callbacks that
  // are rebuilt with the event, so the latest one is kept here.
  const flushRef = useRef<() => void>(() => {});
  const localUse = useRef(new Map<string, LocalUse>());
  const inputRef = useRef<HTMLInputElement>(null);

  const noteContact = useCallback(
    (at: string) => {
      const ms = new Date(at).getTime();
      if (Number.isNaN(ms) || ms <= lastContactRef.current) {
        return;
      }
      lastContactRef.current = ms;
      setLastContact(at);
      try {
        localStorage.setItem(lastContactKey(eventId), at);
      } catch {
        // Storage being unavailable only loses the line across reloads.
      }
    },
    [eventId],
  );

  useEffect(() => {
    let stopped = false;

    // A fresh bundle whenever there is a connection, so a ticket sold or
    // cancelled after the last visit is not carried around for ever. The
    // result of this request is also the honest answer to "is there a
    // network?", which navigator.onLine is not, and each success moves the
    // offline session's hour forward.
    const refreshBundle = async () => {
      try {
        const response = await fetch(
          `/api/events/${eventId}/checkin-bundle`,
          {
            cache: "no-store",
            signal: AbortSignal.timeout(BUNDLE_FETCH_TIMEOUT_MS),
          },
        );
        if (stopped) {
          return;
        }
        setOnline(true);
        if (!response.ok) {
          return;
        }
        // The server answered, so this is the phone's latest real contact even
        // if the payload turns out to be for another event.
        const contactAt = new Date().toISOString();
        noteContact(contactAt);
        const payload = await verifyEnvelope(await response.json());
        if (!payload || payload.event.id !== eventId) {
          return;
        }
        const record: StoredBundle = {
          eventId,
          savedAt: contactAt,
          payload,
        };
        // The bundle is the door, so it is stored before anything else. A store
        // that refuses the write must not hide the form: this render already has
        // the bundle in memory.
        await saveBundle(record).catch(() => {});
        if (!stopped) {
          setBundle(record);
          setPhase("ready");
        }
      } catch {
        // Offline: the stored bundle is the door, and the badge says so.
        if (!stopped) {
          setOnline(false);
        }
      }
    };

    const updateOnline = () => setOnline(navigator.onLine);
    const onOnline = () => {
      updateOnline();
      void refreshBundle();
    };
    updateOnline();
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", updateOnline);
    refreshRef.current = () => void refreshBundle();

    (async () => {
      // Read from the device first, so a reload on a phone with no signal opens
      // on the saved tickets instead of waiting on the network.
      const stored = await loadBundle(eventId).catch(() => undefined);
      const scans = await listScans(eventId).catch(() => []);
      if (stopped) {
        return;
      }

      // The contact kept from an earlier visit, so an offline reload shows the
      // hour from when the phone was last really talking to the server.
      try {
        const kept = localStorage.getItem(lastContactKey(eventId));
        if (kept && !Number.isNaN(new Date(kept).getTime())) {
          lastContactRef.current = new Date(kept).getTime();
          setLastContact(kept);
        }
      } catch {
        // No stored contact: the bundle's own time is the fallback.
      }

      if (stored) {
        setBundle(stored);
        setPhase("ready");
      }
      for (const scan of scans) {
        localUse.current.set(normaliseCode(scan.code), {
          at: scan.scannedAt,
          by: stored?.payload.scannedBy.name ?? "this device",
        });
      }
      setSaved(scans.length);

      // A queue left over from the last visit goes up before anything else, so a
      // phone that spent the night offline starts this visit clean.
      if (scans.length > 0) {
        void flushRef.current();
      }

      // With a saved copy the door is already open, so the refresh runs behind
      // it and cannot take the form away. With nothing saved, the refresh is what
      // decides between the form and the "no bundle" explanation.
      if (stored) {
        void refreshBundle();
        return;
      }

      await refreshBundle();

      if (!stopped) {
        setPhase((current) => (current === "ready" ? current : "missing"));
      }
    })();

    // Cache this page for an offline reload. The page reports the assets it
    // already fetched, because on a first visit the worker starts too late to
    // see those requests itself.
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then(async () => {
          const registration = await navigator.serviceWorker.ready;
          const assets = performance
            .getEntriesByType("resource")
            .map((entry) => entry.name)
            .filter((name) => name.includes("/_next/static/"));
          registration.active?.postMessage({
            type: "cache-door",
            url: window.location.pathname,
            urls: assets,
          });
        })
        .catch(() => {
          // No service worker means no offline reload; scanning still works
          // while the page stays open.
        });
    }

    return () => {
      stopped = true;
      refreshRef.current = () => {};
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, [eventId, noteContact]);

  // Sending the queue. Each scan keeps the time it was taken, and the server
  // answers for each one, so what is left in IndexedDB is exactly what still has
  // to go up. Nothing here decides a scan twice: the phone's admission stands,
  // and the server's answer says whether the record agrees.
  const flush = useCallback(async () => {
    if (flushing.current) {
      return;
    }
    flushing.current = true;

    try {
      // The timer asks every thirty seconds. With an empty queue there is
      // nothing to send, and printing "Sending..." each time would make a quiet
      // door look busy.
      const queued = await listScans(eventId).catch(() => []);
      if (queued.length === 0) {
        setSync({ state: "idle" });
        return;
      }
      setSync({ state: "syncing" });
      const report = await syncQueuedScans(eventId);
      const remaining = (await listScans(eventId).catch(() => [])).length;
      setSaved(remaining);

      if (!report.ok) {
        // Being offline is the door's normal state, not a fault to shout about.
        setSync(
          navigator.onLine
            ? {
                state: "error",
                message: report.error ?? "The scans could not be sent.",
              }
            : { state: "idle" },
        );
        return;
      }

      if (report.synced === 0) {
        setSync({ state: "idle" });
        return;
      }

      setOnline(true);
      noteContact(new Date().toISOString());
      if (report.refused.length > 0) {
        // Kept for the rest of the visit: a refused admission is something the
        // organiser has to know about, not a message that scrolls away.
        setConflicts((current) =>
          [...current, ...report.refused].slice(-6),
        );
      }
      setSync({
        state: "done",
        at: new Date().toISOString(),
        synced: report.synced,
        refused: report.refused.length,
      });
    } catch {
      setSync({
        state: "error",
        message: "The scans could not be sent. They are still on this device.",
      });
    } finally {
      flushing.current = false;
    }
  }, [eventId, noteContact]);

  useEffect(() => {
    flushRef.current = () => void flush();
  }, [flush]);

  useEffect(() => {
    const onOnline = () => flushRef.current();
    window.addEventListener("online", onOnline);
    const timer = setInterval(() => {
      setNow(Date.now());
      flushRef.current();
      if (
        navigator.onLine &&
        Date.now() - lastContactRef.current > BUNDLE_REFRESH_MS
      ) {
        refreshRef.current();
      }
    }, SYNC_INTERVAL_MS);

    return () => {
      window.removeEventListener("online", onOnline);
      clearInterval(timer);
    };
  }, []);

  const submit = useCallback(
    (raw: string) => {
      if (!bundle) {
        return;
      }

      const normalised = normaliseCode(raw);
      const ticket = bundle.payload.tickets.find(
        (candidate) => normaliseCode(candidate.code) === normalised,
      );
      if (!ticket) {
        setResult({ result: "unknown", message: "No ticket has that code." });
        setCode("");
        inputRef.current?.focus();
        return;
      }

      const used = localUse.current.get(normalised);
      const checkedInAt = used
        ? new Date(used.at)
        : ticket.checkedInAt
          ? new Date(ticket.checkedInAt)
          : null;
      const doorTicket: DoorTicket = {
        code: ticket.code,
        status: used ? "used" : ticket.status,
        eventId,
        eventTitle: bundle.payload.event.title,
        attendeeName: ticket.attendeeName,
        typeName: ticket.typeName,
        checkedInAt,
        checkedInByName: used?.by ?? ticket.checkedInByName,
      };

      const now = new Date();
      const decision = decideCheckin({
        ticket: doorTicket,
        eventId,
        opensAt: new Date(bundle.payload.door.opensAt),
        closesAt: new Date(bundle.payload.door.closesAt),
        now,
      });

      if (decision.result === "accepted") {
        const scannedAt = now.toISOString();
        localUse.current.set(normalised, {
          at: scannedAt,
          by: bundle.payload.scannedBy.name,
        });
        setSaved((count) => count + 1);
        void saveScan({
          clientScanId: crypto.randomUUID(),
          eventId,
          code: ticket.code,
          scannedAt,
          result: "accepted",
        })
          .then(() => flushRef.current())
          .catch(() => {
            // The admission stands on this device even if the queue write
            // failed; it is the queue that is lost, not the person's entry.
          });
      }

      setResult(decision);
      setCode("");
      inputRef.current?.focus();
    },
    [bundle, eventId],
  );

  if (phase === "loading") {
    return <p className="hint">Loading the saved tickets for this door...</p>;
  }

  if (phase === "missing" || !bundle) {
    return (
      <div>
        <p className="form-error" role="alert">
          This device has no signed bundle for this event yet. Open this page
          once with a connection and it will keep working after that.
        </p>
        <p className="hint">
          Nothing has been scanned. Connect to the network, reload this page,
          and the bundle will be saved on the phone.
        </p>
      </div>
    );
  }

  const accepted = result?.result === "accepted";
  // An hour counts from the last real contact, falling back to when the bundle
  // was written if this phone has never recorded one.
  const sessionAnchor = lastContact ?? bundle.savedAt;
  const sessionEnd = offlineSessionEnd(sessionAnchor);
  const sessionOpen = offlineSessionOpen(sessionAnchor, new Date(now));
  // The door's hours come from the signed bundle, so they are the same times
  // the server would apply, with or without a connection.
  const opensAt = new Date(bundle.payload.door.opensAt);
  const closesAt = new Date(bundle.payload.door.closesAt);
  const windowState =
    now < opensAt.getTime()
      ? "before"
      : now > closesAt.getTime()
        ? "after"
        : "open";

  return (
    <div>
      <div className="door-status">
        <span className={`badge badge-${online ? "published" : "used"}`}>
          {online ? "Online" : "Offline"}
        </span>
        {/* Online the page is just the check-in screen. The saved copy and the
            session line only mean something when the signal is gone, so they
            appear then, with the queue message kept for either state. */}
        {!online ? (
          <>
            <span>
              Saved tickets from {formatWhen(new Date(bundle.savedAt))}, signed
              for {bundle.payload.scannedBy.name}.
            </span>
            <span>
              Offline session until {formatWhen(sessionEnd)}
              {sessionOpen
                ? " (an hour from the last contact with the server)."
                : " — that hour has passed. Scans still work and stay on this phone; refresh when there is signal."}
            </span>
          </>
        ) : null}
      </div>

      {sync.state === "syncing" ? (
        <p className="hint" role="status">
          Sending the scans on this device...
        </p>
      ) : null}

      {sync.state === "error" ? (
        <p className="form-error" role="alert">
          {sync.message}
        </p>
      ) : null}

      {sync.state === "done" ? (
        <p className="hint" role="status">
          {sync.synced} scan{sync.synced === 1 ? "" : "s"} reached the server at{" "}
          {formatWhen(new Date(sync.at))}
          {sync.refused > 0
            ? `; ${sync.refused} could not be applied and ${sync.refused === 1 ? "is" : "are"} listed below.`
            : "."}
        </p>
      ) : null}

      {/* No send button. The queue goes up on its own when the page loads, when
          the phone reconnects, after each admission and on the timer, so a
          manual send gave the door nothing but something to wait on. */}
      {saved > 0 ? (
        <p className="hint" role="status">
          {saved === 1
            ? "1 person was admitted offline on this phone"
            : `${saved} people were admitted offline on this phone`}
          . {saved === 1 ? "That entry stays" : "Those entries stay"} here and
          reach the server by {saved === 1 ? "itself" : "themselves"} once there
          is a connection. Scanning carries on.
        </p>
      ) : null}

      {windowState === "before" ? (
        <div>
          <p className="hint">
            Scanning opens at {formatWhen(opensAt)}, two hours before the
            start.
          </p>
          <p className="event-meta">
            Scanning opens in{" "}
            <CheckinCountdown opensAt={bundle.payload.door.opensAt} />.
          </p>
        </div>
      ) : windowState === "after" ? (
        <p className="hint">
          Scanning closed at {formatWhen(closesAt)}, three hours after the
          event ended. Every ticket and scan is still on record on the
          dashboard.
        </p>
      ) : (
        <>
          <p className="hint">
            Scanning is open from {formatWhen(opensAt)} until{" "}
            {formatWhen(closesAt)}. Scans are decided on this phone, so the
            door keeps working when the signal drops; each one reaches the
            server as soon as this phone has a connection again.
          </p>

          <form
            className="form"
            onSubmit={(event) => {
              event.preventDefault();
              submit(code);
            }}
          >
            <div className="field">
              <label htmlFor="door-code">Ticket code</label>
              <input
                ref={inputRef}
                id="door-code"
                name="code"
                type="text"
                className="scan-input"
                placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XX"
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                autoFocus
                value={code}
                maxLength={32}
                onChange={(event) =>
                  setCode(formatCodeForTyping(event.target.value))
                }
                required
              />
              <p className="hint">
                Dashes are added as you type, the way the ticket prints them,
                so a code can be typed straight through.
              </p>
            </div>

            <CheckInScanner onCode={submit} />

            <div>
              <button className="btn" type="submit">
                Check in
              </button>
            </div>
          </form>
        </>
      )}

      {result ? (
        <div className={accepted ? ACCEPTED : "scan-result scan-refused"}>
          <p className="scan-verdict">
            {accepted ? "Admitted" : refusalLabel(result.result)}
          </p>
          <p>{result.message}</p>
          {result.ticket ? (
            <p className="hint">
              {result.ticket.attendeeName} &middot; {result.ticket.typeName}{" "}
              &middot; {result.ticket.code}
            </p>
          ) : null}
        </div>
      ) : null}

      {conflicts.length > 0 ? (
        <div className="scan-result">
          <p className="scan-verdict">Refused when syncing</p>
          <p className="hint">
            These were taken on this device, but the server would not apply
            them. Each one says why.
          </p>
          <ul>
            {conflicts.map((conflict) => (
              <li key={conflict.clientScanId}>{conflict.message}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function refusalLabel(result: string) {
  switch (result) {
    case "already_used":
      return "Already used";
    case "cancelled":
      return "Cancelled ticket";
    case "wrong_event":
      return "Wrong event";
    case "outside_window":
      return "Scanning closed";
    default:
      return "Unknown code";
  }
}
