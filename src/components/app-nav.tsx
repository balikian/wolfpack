"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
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

// The same places on phones and computers: five main ones, then More. On
// phones they're tabs along the bottom and More is a page (/more, which
// also has Profile); on computers they're links along the top bar and More
// drops down. Profile is your photo at the end of the top bar (ProfileLink).
const MAIN: Item[] = [
  { href: "/", label: "Basecamp", Icon: HomeIcon },
  { href: "/events", label: "Events", Icon: CalendarIcon, unread: anyEvent },
  // Circle chats live on the circle pages, so new messages there light this dot.
  { href: "/circles", label: "Circles", Icon: CircleIcon, unread: anyCircle },
  { href: "/reports", label: "Reports", Icon: ReportIcon, unread: anyReport },
  { href: "/chat", label: "Chat", Icon: ChatIcon, unread: (k) => k === "everyone" },
];
const MORE: Item[] = [
  { href: "/spots", label: "Spots", Icon: MapIcon },
  { href: "/photos", label: "Photos", Icon: PhotoIcon },
  { href: "/members", label: "Members", Icon: PeopleIcon },
  { href: "/leaderboard", label: "Leaderboard", Icon: TrophyIcon },
];
const TABS: Item[] = [...MAIN, { href: "/more", label: "More", Icon: MoreIcon }];
const UNDER_MORE = ["/more", "/profile", ...MORE.map((m) => m.href)];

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
      {MAIN.map(({ href, label, unread }) => {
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
      <MoreMenu path={path} />
    </nav>
  );
}

// How long the More menu waits after the mouse leaves before closing, so
// a wobbly path from the button to the list doesn't shut it.
const HOVER_CLOSE_MS = 250;

/**
 * Computers: "More ▾" in the top bar, a short list that drops down when the
 * mouse is over it. Clicking (or Enter) opens it too, for keyboards and
 * touch screens.
 */
function MoreMenu({ path }: { path: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const closing = useRef<number | undefined>(undefined);
  // Opened by the mouse just now: a click that follows keeps it open.
  const byHover = useRef(false);
  const active = MORE.some(({ href }) => isActive(href, path));

  // Closes on a click elsewhere or Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => () => window.clearTimeout(closing.current), []);

  return (
    <div
      ref={box}
      className="relative"
      onPointerEnter={(e) => {
        if (e.pointerType !== "mouse") return;
        window.clearTimeout(closing.current);
        if (!open) {
          byHover.current = true;
          setOpen(true);
        }
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== "mouse") return;
        window.clearTimeout(closing.current);
        closing.current = window.setTimeout(() => {
          byHover.current = false;
          setOpen(false);
        }, HOVER_CLOSE_MS);
      }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => {
          if (byHover.current) byHover.current = false;
          else setOpen((o) => !o);
        }}
        className={`relative flex items-center gap-1 rounded-md px-3 py-2 text-sm font-semibold ${
          active || open ? "text-on-forest" : "text-on-forest/75 hover:text-on-forest"
        }`}
      >
        More
        <span aria-hidden className={`text-[10px] transition-transform ${open ? "rotate-180" : ""}`}>
          ▾
        </span>
        {active && <span aria-hidden className="absolute inset-x-3 -bottom-0.5 h-1 rounded-t-sm bg-blaze" />}
      </button>
      {open && (
        <div className="absolute top-full right-0 z-[1200] pt-2">
          <ul className="flex w-48 flex-col rounded-md border border-line bg-card py-1 text-ink shadow-lg">
            {MORE.map(({ href, label, Icon }) => {
              const here = isActive(href, path);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={() => {
                      byHover.current = false;
                      setOpen(false);
                    }}
                    aria-current={here ? "page" : undefined}
                    className={`flex min-h-11 items-center gap-3 px-3 text-sm hover:bg-paper ${here ? "font-bold" : "font-semibold"}`}
                  >
                    <Icon className={`size-5 ${here ? "text-blaze" : "text-muted"}`} />
                    {label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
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
