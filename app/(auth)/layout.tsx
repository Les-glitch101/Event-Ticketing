import { SiteHeader } from "@/components/site-header";

// Sign-in, registration, verification and the reset pages share this layout.
// They are reachable while signed in, which is what lets an unverified account
// stay on /verify-phone after registering.
export default function AuthLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <SiteHeader />
      {children}
    </>
  );
}
