import { redirect } from "next/navigation";

import { SiteHeader } from "@/components/site-header";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";

// Registration is not finished until the email address is confirmed, so a
// signed-in account with an unconfirmed address is kept on /verify-email no
// matter which page it asks for.
export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await getCurrentUser();

  if (user) {
    const account = await prisma.user.findUnique({
      where: { id: user.id },
      select: { emailVerifiedAt: true },
    });

    if (account && !account.emailVerifiedAt) {
      redirect("/verify-email");
    }
  }

  return (
    <>
      <SiteHeader />
      {children}
    </>
  );
}
