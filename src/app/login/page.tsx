import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { devSwitcherEnabled } from "@/lib/dev";
import { LoginForm } from "./login-form";
import { BadgeScreen } from "@/components/badge-screen";
import { CookieWarning } from "@/components/cookie-warning";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <BadgeScreen title="Sign in to Wolfpack">
      <p>Members only.</p>
      <CookieWarning />
      <Suspense>
        <LoginForm />
      </Suspense>
      <p className="max-w-xs text-center text-sm opacity-80">
        No account? Ask a member for an invite.
      </p>
      {devSwitcherEnabled && (
        <Link href="/dev/switch" className="text-sm font-semibold underline">
          Switch account (local testing)
        </Link>
      )}
    </BadgeScreen>
  );
}
