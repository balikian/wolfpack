"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  CalendarIcon,
  ChatIcon,
  CircleIcon,
  HomeIcon,
  MapIcon,
  MoreIcon,
  PeopleIcon,
  PhotoIcon,
  ReportIcon,
  TrophyIcon,
} from "./icons";
import { Avatar } from "./avatar";
import { NewDot, useHasUnread } from "./unread";

type Item = {
  href: string;
  label: string;
  Icon: (p: { className?: string }) => React.ReactNode;
  /** Which unread places light this link's dot. */
  unread?: (key: string) => boolean;
};

const anyEvent = (k: string) => k.startsWith("event:");
const anyCircle = (k: string) => k.startsWith("circle:");
const anyReport = (k: string) => k.startsWith("report:");

// Phones: six tabs along the bottom; trip reports, photos, members, the
// leaderboard and profile sit under More (new reports light its dot).
// Desktop: everything along the top bar.
const TABS: Item[] = [
  { href: "/", label: "Basecamp", Icon: HomeIcon },
  { href: "/events", label: "Events", Icon: CalendarIcon, unread: anyEvent },
  // Circle chats live on the circle pages, so new messages there light this dot.
  { href: "/circles", label: "Circles", Icon: CircleIcon, unread: anyCircle },
  { href: "/spots", label: "Spots", Icon: MapIcon },
  { href: "/chat", label: "Chat", Icon: ChatIcon, unread: (k) => k === "everyone" },
  { href: "/more", label: "More", Icon: MoreIcon, unread: anyReport },
];
const TOP: Item[] = [
  ...TABS.slice(0, 5),
  { href: "/reports", label: "Reports", Icon: ReportIcon, unread: anyReport },
  { href: "/photos", label: "Photos", Icon: PhotoIcon },
  { href: "/members", label: "Members", Icon: PeopleIcon },
  { href: "/leaderboard", label: "Leaderboard", Icon: TrophyIcon },
  // Profile is your photo, at the end of the top bar (ProfileLink).
];
const UNDER_MORE = ["/more", "/reports", "/photos", "/members", "/leaderboard", "/profile"];

function isActive(href: string, path: string) {
  if (href === "/") return path === "/";
  if (href === "/more") return UNDER_MORE.some((p) => path === p || path.startsWith(`${p}/`));
  return path === href || path.startsWith(`${href}/`);
}

/** Desktop: links along the top bar. */
export function TopNav() {
  return <TopNavView path={usePathname()} />;
}

/** The same, for a given path ("" highlights nothing, while it's loading). */
export function TopNavView({ path }: { path: string }) {
  return (
    <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
      {TOP.map(({ href, label, unread }) => {
        const active = isActive(href, path);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`relative rounded-md px-3 py-2 text-sm font-semibold ${
              active ? "text-on-forest" : "text-on-forest/75 hover:text-on-forest"
            }`}
          >
            {label}
            {unread && <LinkDot match={unread} className="absolute top-1.5 right-1 size-2" />}
            {active && <span aria-hidden className="absolute inset-x-3 -bottom-0.5 h-1 rounded-t-sm bg-blaze" />}
          </Link>
        );
      })}
    </nav>
  );
}

/** Phones: the tab bar along the bottom. */
export function TabBar() {
  return <TabBarView path={usePathname()} />;
}

/** The same, for a given path ("" highlights nothing, while it's loading). */
export function TabBarView({ path }: { path: string }) {
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-[1100] grid grid-cols-6 border-t border-line bg-card pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {TABS.map(({ href, label, Icon, unread }) => {
        const active = isActive(href, path);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`relative flex min-h-14 flex-col items-center justify-center gap-0.5 pt-1.5 pb-1 text-[11px] ${
              active ? "font-bold text-ink" : "text-muted"
            }`}
          >
            {active && <span aria-hidden className="absolute inset-x-[32%] top-0 h-1 rounded-b-sm bg-blaze" />}
            <Icon />
            {unread && <LinkDot match={unread} className="absolute top-2 left-1/2 ml-2 ring-2 ring-card" />}
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Your photo in the top bar, linking to your profile; ringed while you're there. */
export function ProfileLink({ name, url }: { name: string; url: string | null }) {
  const active = isActive("/profile", usePathname());
  return (
    <Link
      href="/profile"
      aria-label="Your profile"
      aria-current={active ? "page" : undefined}
      className={`flex size-10 shrink-0 rounded-full ring-2 ${active ? "ring-blaze" : "ring-on-forest/70 hover:ring-on-forest"}`}
    >
      <Avatar name={name} url={url} size={40} />
    </Link>
  );
}

/** The unread dot on a nav link. */
function LinkDot({ match, className }: { match: (key: string) => boolean; className: string }) {
  return useHasUnread(match) ? <NewDot className={className} /> : null;
}
