import Link from "next/link";

import { signOutAction } from "@/lib/actions/auth";
import { getCurrentUser } from "@/lib/session";

export async function SiteHeader() {
  const user = await getCurrentUser();

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="brand" href="/">
          Event Ticketing
        </Link>

        <nav className="nav">
          {user ? (
            <>
              {user.role === "attendee" ? (
                <Link className="btn btn-quiet" href="/tickets">
                  My tickets
                </Link>
              ) : null}
              {user.role === "organiser" || user.role === "admin" ? (
                <Link className="btn btn-quiet" href="/organiser">
                  {user.role === "admin" ? "All events" : "My events"}
                </Link>
              ) : null}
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
      </div>
    </header>
  );
}
