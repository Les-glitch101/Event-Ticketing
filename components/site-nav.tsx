"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useState } from "react";

import { signOutAction } from "@/lib/actions/auth";

type NavUser = {
  name: string;
  role: string;
};

// On a phone the links fold into a menu under the brand, because the same row
// of buttons there wraps into two or three ragged lines. The toggle is hidden
// from 40rem up, where the row has the space it needs.
export function SiteNav({ user }: { user: NavUser | null }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panelId = useId();

  // A chosen link changes the route, so the menu has done its job and closes.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  // Escape closes it without moving focus away from where the person was.
  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  return (
    <>
      <button
        className="nav-toggle"
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="nav-toggle-bar" aria-hidden="true" />
        <span className="nav-toggle-bar" aria-hidden="true" />
        <span className="nav-toggle-bar" aria-hidden="true" />
      </button>

      <nav id={panelId} className={open ? "nav open" : "nav"}>
        {user ? (
          <>
            {user.role === "attendee" ? (
              <Link className="btn btn-quiet" href="/tickets">
                My tickets
              </Link>
            ) : null}
            {user.role === "organiser" ? (
              <Link className="btn btn-quiet" href="/organiser">
                My events
              </Link>
            ) : null}
            {/* An admin runs the accounts and reads every event; the event
                screens themselves belong to its organiser. */}
            {user.role === "admin" ? (
              <Link className="btn btn-quiet" href="/admin">
                Admin
              </Link>
            ) : null}
            <Link className="btn btn-quiet" href="/profile">
              Profile
            </Link>
            <span className="who">
              {user.name}
              <span className="tag">{user.role}</span>
            </span>
            <form action={signOutAction}>
              <button className="btn btn-quiet" type="submit">
                Sign out
              </button>
            </form>
          </>
        ) : (
          <>
            <Link className="btn btn-quiet" href="/signin">
              Sign in
            </Link>
            <Link className="btn" href="/register">
              Create account
            </Link>
          </>
        )}
      </nav>
    </>
  );
}
