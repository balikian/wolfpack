import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { devSwitcherEnabled } from "@/lib/dev";
import { MapIcon, PeopleIcon, PhotoIcon, TrophyIcon, UserIcon } from "@/components/icons";
import { AnyUnreadDot } from "@/components/unread";
import { InstallHelp } from "@/components/install-app";

export const metadata: Metadata = { title: "More" };

// The phone tab bar's "More": everything that doesn't get its own tab.
// On computers the same links (but Profile, which is your photo) are in the
// top bar's More menu.
export default function MorePage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <h1 className="display text-4xl">More</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <MoreContent />
      </Suspense>
    </main>
  );
}

async function MoreContent() {
  const me = await requireMember();
  const links: {
    href: string;
    label: string;
    hint: string;
    Icon: (p: { className?: string }) => React.ReactNode;
    /** Lights an unread dot for places starting with this (see unread.tsx). */
    dot?: string;
  }[] = [
    { href: "/spots", label: "Spots", hint: "Saved places on the map, and saving a new one", Icon: MapIcon },
    { href: "/photos", label: "Photos", hint: "Albums, and every event's photos", Icon: PhotoIcon },
    {
      href: "/members",
      label: me.role === "admin" ? "Members & invites" : "Members",
      hint: "Everyone in the pack, with call and text links",
      Icon: PeopleIcon,
    },
    {
      href: "/leaderboard",
      label: "Leaderboard",
      hint: "Points for showing up, hosting and cooking",
      Icon: TrophyIcon,
    },
    { href: "/profile", label: "Profile", hint: "Your name, phone, look and RSVPs", Icon: UserIcon },
  ];

  return (
    <>
      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-card">
        {links.map(({ href, label, hint, Icon, dot }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-16 items-center gap-3 px-4 py-3">
              <Icon className="size-6 text-muted" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-2 font-semibold">
                  {label}
                  {dot && <AnyUnreadDot prefix={dot} />}
                </span>
                <span className="text-sm text-muted">{hint}</span>
              </span>
              <span className="text-muted" aria-hidden>
                ›
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <section className="flex flex-col gap-3 rounded-lg border border-line bg-card p-4">
        <h2 className="label">Add to home screen</h2>
        <InstallHelp />
      </section>
      <div className="flex flex-wrap gap-3">
        {devSwitcherEnabled && (
          <Link
            href="/dev/switch"
            className="inline-flex min-h-11 items-center rounded-md border-[1.5px] border-blaze px-4 font-semibold"
          >
            Switch account (dev)
          </Link>
        )}
        <form action="/auth/signout" method="post">
          <button type="submit" className="min-h-11 rounded-md border-[1.5px] border-ink px-4 font-semibold">
            Sign out
          </button>
        </form>
      </div>
    </>
  );
}
