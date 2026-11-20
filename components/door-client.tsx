"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CheckInScanner } from "@/components/checkin-scanner";
import {
  decideCheckin,
  normaliseCode,
  type DoorTicket,
} from "@/lib/checkin-decision";
import type { ScanResult } from "@/lib/checkin-types";
import { formatWhen } from "@/lib/datetime";
import { listScans, loadBundle, saveBundle, saveScan } from "@/lib/door-storage";
import type { StoredBundle } from "@/lib/door-types";
import { verifyEnvelope } from "@/lib/door-verify";

type Props = {
  eventId: string;
};

type Phase = "loading" | "ready" | "missing";

type LocalUse = { at: string; by: string };

const ACCEPTED = "scan-result scan-accepted";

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
  const localUse = useRef(new Map<string, LocalUse>());
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let stopped = false;
    const updateOnline = () => setOnline(navigator.onLine);
    updateOnline();
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);

    (async () => {
      const stored = await loadBundle(eventId).catch(() => null);
      const scans = await listScans(eventId).catch(() => []);
      if (stopped) {
        return;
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

      // A fresh bundle whenever there is a connection, so a ticket sold or
      // cancelled after the last visit is not carried around for ever. The
      // result of this request is also the honest answer to "is there a
      // network?", which navigator.onLine is not: a phone can be on a network
      // that goes nowhere.
      try {
        const response = await fetch(
          `/api/events/${eventId}/checkin-bundle`,
          { cache: "no-store" },
        );
        if (!stopped) {
          setOnline(true);
        }
        if (response.ok) {
          const payload = await verifyEnvelope(await response.json());
          if (payload && payload.event.id === eventId) {
            const record: StoredBundle = {
              eventId,
              savedAt: new Date().toISOString(),
              payload,
            };
            await saveBundle(record);
            if (!stopped) {
              setBundle(record);
              setPhase("ready");
            }
          }
        }
      } catch {
        // Offline: the stored bundle is the door, and the badge says so.
        if (!stopped) {
          setOnline(false);
        }
      }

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
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
    };
  }, [eventId]);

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
        }).catch(() => {
          // The admission stands on this device even if the queue write failed;
          // it is the queue that is lost, not the person's entry.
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

  return (
    <div>
      <div className="door-status">
        <span className={`badge badge-${online ? "published" : "used"}`}>
          {online ? "Online" : "Offline"}
        </span>
        <span>
          {saved} scan{saved === 1 ? "" : "s"} saved on this device, waiting to
          sync.
        </span>
        <span>
          Bundle from {formatWhen(new Date(bundle.savedAt))}, signed for{" "}
          {bundle.payload.scannedBy.name}.
        </span>
      </div>

      <p className="hint">
        Scanning is open from {formatWhen(new Date(bundle.payload.door.opensAt))}{" "}
        until {formatWhen(new Date(bundle.payload.door.closesAt))}. Scans are
        decided on this phone and kept here; they reach the server when sync
        arrives.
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
            onChange={(event) => setCode(event.target.value)}
            required
          />
        </div>

        <CheckInScanner onCode={submit} />

        <div>
          <button className="btn" type="submit">
            Check in
          </button>
        </div>
      </form>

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
