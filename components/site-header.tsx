import Link from "next/link";

import { SiteNav } from "@/components/site-nav";
import { getCurrentUser } from "@/lib/session";

export async function SiteHeader() {
  const user = await getCurrentUser();

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link className="brand" href="/">
          Event Ticketing
        </Link>

        <SiteNav
          user={user ? { name: user.name, role: user.role } : null}
        />
      </div>
    </header>
  );
}
