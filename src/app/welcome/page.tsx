import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { avatarUrl } from "@/lib/avatars";
import { greetingName } from "@/lib/names";
import { BadgeScreen } from "@/components/badge-screen";
import { AvatarEditor } from "@/components/avatar-editor";

export const metadata: Metadata = { title: "Add a photo" };

// Right after someone joins through an invite: a chance to add a profile
// photo before going in. Skipping is fine; Profile has the same thing.
export default function WelcomePage() {
  return (
    <BadgeScreen title="Welcome to Wolfpack">
      <Suspense fallback={<p>Loading…</p>}>
        <WelcomeContent />
      </Suspense>
    </BadgeScreen>
  );
}

async function WelcomeContent() {
  const me = await requireMember();
  const url = avatarUrl(me.avatar_path);
  return (
    <div className="flex w-full max-w-xs flex-col items-center gap-4">
      <p>
        You&apos;re in, {greetingName(me)}! Add a photo so the pack can put a face to your name.
      </p>
      <AvatarEditor meId={me.id} name={me.display_name} url={url} doneHref="/" tone="badge" />
      <Link href="/" className="min-h-11 content-center font-semibold underline">
        {url ? "Go in" : "Skip for now"}
      </Link>
    </div>
  );
}
