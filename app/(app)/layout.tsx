import { redirect } from "next/navigation";

import { SiteHeader } from "@/components/site-header";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";

// Registration is not finished until the cell number is confirmed, so a signed-in
// account with an unconfirmed number is kept on /verify-phone no matter which
// address it asks for. Accounts made before numbers existed (the seeded users)
// have no phone and are let through rather than locked out of their own data.
export default async function AppLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await getCurrentUser();

  if (user) {
    const account = await prisma.user.findUnique({
      where: { id: user.id },
      select: { phone: true, phoneVerifiedAt: true },
    });

    if (account?.phone && !account.phoneVerifiedAt) {
      redirect("/verify-phone");
    }
  }

  return (
    <>
      <SiteHeader />
      {children}
    </>
  );
}
