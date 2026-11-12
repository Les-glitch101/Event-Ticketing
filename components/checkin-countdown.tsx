"use client";

import { useEffect, useState } from "react";

import { formatTimeUntil } from "@/lib/countdown";

// The page is rendered on the server, so a plain duration computed there is
// already stale by the time it is read. This ticks on the device instead, which
// is what a volunteer standing at the door actually needs.
export function CheckinCountdown({ opensAt }: { opensAt: string }) {
  const target = new Date(opensAt).getTime();
  const [left, setLeft] = useState<string | null>(null);

  useEffect(() => {
    const update = () => setLeft(formatTimeUntil(target));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [target]);

  // Nothing is printed until the device has read its own clock, which keeps the
  // server and browser markup identical on the first paint.
  return (
    <strong suppressHydrationWarning>
      {left ?? "less than a minute"}
    </strong>
  );
}
