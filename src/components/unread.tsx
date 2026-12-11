"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

// Unread dots. The database works out what's new for this person
// (public.my_unread(), which only ever looks at what they're allowed to see);
// this keeps a copy in the browser and asks again on every page change, when
// the app comes back on screen, and once a minute while it's open.

export type Place = "everyone" | "circle" | "event" | "report";

type Unread = {
  /** Places with something new, as "event:<id>", "circle:<id>", "report:<id>" or "everyone". Null until first loaded. */
  keys: Set<string> | null;
  refresh: () => Promise<void>;
  markSeen: (place: Place, id?: string) => Promise<void>;
};

const UnreadContext = createContext<Unread>({
  keys: null,
  refresh: async () => {},
  markSeen: async () => {},
});

const POLL_MS = 60 * 1000;

const keyOf = (place: Place, id?: string) => (place === "everyone" ? place : `${place}:${id}`);

export function UnreadProvider({ children }: { children: React.ReactNode }) {
  const [keys, setKeys] = useState<Set<string> | null>(null);
  // Places being marked seen right now: left out of any answer that arrives
  // meanwhile, which may have been worked out before the mark landed.
  const pending = useRef(new Set<string>());
  // Only the newest answer counts, whatever order they come back in.
  const asked = useRef(0);
  const applied = useRef(0);

  const refresh = useCallback(async () => {
    const n = ++asked.current;
    const { data, error } = await createClient().rpc("my_unread");
    if (error || !data || n < applied.current) return;
    applied.current = n;
    const rows = data as { place: Place; place_id: string | null }[];
    const next = new Set(rows.map((r) => keyOf(r.place, r.place_id ?? undefined)));
    for (const k of pending.current) next.delete(k);
    setKeys(next);
  }, []);

  const markSeen = useCallback(
    async (place: Place, id?: string) => {
      const key = keyOf(place, id);
      pending.current.add(key);
      setKeys((current) => {
        if (!current?.has(key)) return current;
        const next = new Set(current);
        next.delete(key);
        return next;
      });
      try {
        // Refused for places this person can't see; nothing to do then.
        await createClient().rpc("mark_seen", { what: place, what_id: id ?? null });
        await refresh();
      } finally {
        pending.current.delete(key);
      }
    },
    [refresh],
  );

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const value = useMemo(() => ({ keys, refresh, markSeen }), [keys, refresh, markSeen]);
  return <UnreadContext value={value}>{children}</UnreadContext>;
}

export function useUnread() {
  return useContext(UnreadContext);
}

/** Asks again on every page change (including the first page). Wrap in Suspense. */
export function UnreadOnNavigate() {
  const path = usePathname();
  const { refresh } = useUnread();
  useEffect(() => {
    void refresh();
  }, [path, refresh]);
  return null;
}

/** Marks a place seen when its page opens, and again whenever it comes back on screen. */
export function MarkSeen({ place, id }: { place: Place; id?: string }) {
  const { markSeen } = useUnread();
  useEffect(() => {
    void markSeen(place, id);
    const onVisible = () => {
      if (document.visibilityState === "visible") void markSeen(place, id);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [place, id, markSeen]);
  return null;
}

/** True if any of these places has something new. */
export function useHasUnread(match: (key: string) => boolean) {
  const { keys } = useUnread();
  if (!keys) return false;
  for (const k of keys) if (match(k)) return true;
  return false;
}

/** A blaze dot in the corner of a card, when the place has something new. Its parent needs `relative`. */
export function UnreadDot({ place, id, className = "" }: { place: Place; id?: string; className?: string }) {
  const { keys } = useUnread();
  if (!keys?.has(keyOf(place, id))) return null;
  return <NewDot className={className} />;
}

/** The dot itself, with words for screen readers. */
export function NewDot({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-block size-2.5 shrink-0 rounded-full bg-blaze ${className}`}>
      <span className="sr-only">New</span>
    </span>
  );
}

/** A dot when anything new is in places of one kind, by key prefix ("report:"). */
export function AnyUnreadDot({ prefix, className = "" }: { prefix: string; className?: string }) {
  return useHasUnread((k) => k.startsWith(prefix)) ? <NewDot className={className} /> : null;
}
