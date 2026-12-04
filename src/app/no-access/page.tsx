import type { Metadata } from "next";
import { BadgeScreen } from "@/components/badge-screen";

export const metadata: Metadata = { title: "No access" };

// Signed in, but not an active member (deactivated, or never invited).
export default function NoAccessPage() {
  return (
    <BadgeScreen title="No access to Wolfpack">
      <p className="max-w-xs">
        This account doesn&apos;t have access. If you think that&apos;s a
        mistake, ask an admin for an invite.
      </p>
      <form action="/auth/signout" method="post">
        <button type="submit" className="min-h-11 rounded-md border border-on-forest/50 px-4">
          Sign out
        </button>
      </form>
    </BadgeScreen>
  );
}
