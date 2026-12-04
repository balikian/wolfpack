import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import type { Circle } from "@/lib/circles";
import { loadPhotoSpace, signPhotoPaths } from "@/lib/photos";
import { formatBytes } from "@/lib/photo-types";
import { formatDay } from "@/lib/time";
import { PhotoIcon, PlusIcon } from "@/components/icons";

/* eslint-disable @next/next/no-img-element -- private photos through signed links; see photo-grid.tsx */

export const metadata: Metadata = { title: "Photos" };

type Place = {
  album_id: string | null;
  event_id: string | null;
  photo_count: number;
  latest_at: string;
  cover_thumb: string;
};
type Album = { id: string; title: string; circle_id: string | null; created_at: string };
type EventInfo = { id: string; title: string; circle_id: string | null; starts_at: string };
type Entry = { key: string; href: string; title: string; detail: string; cover: string | null; latest: number };

export default function PhotosPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="display text-4xl">Photos</h1>
        <Link
          href="/photos/new"
          className="inline-flex min-h-11 items-center gap-2 rounded-md bg-blaze px-4 font-semibold text-on-blaze"
        >
          <PlusIcon />
          New album
        </Link>
      </header>
      <Suspense fallback={<p>Loading…</p>}>
        <PhotosContent />
      </Suspense>
    </main>
  );
}

async function PhotosContent() {
  await requireMember();
  await connection();
  const supabase = await createClient();

  // Row-level security limits all of these to what this person can see.
  const [{ data: placeRows }, { data: albums }, space] = await Promise.all([
    supabase.rpc("photo_places"),
    supabase.from("albums").select("id, title, circle_id, created_at").returns<Album[]>(),
    loadPhotoSpace(),
  ]);
  const places = (placeRows ?? []) as Place[];
  const eventIds = places.flatMap((p) => (p.event_id ? [p.event_id] : []));
  const { data: events } = eventIds.length
    ? await supabase.from("events").select("id, title, circle_id, starts_at").in("id", eventIds).returns<EventInfo[]>()
    : { data: [] as EventInfo[] };

  const circleIds = [
    ...new Set([...(albums ?? []), ...(events ?? [])].flatMap((x) => (x.circle_id ? [x.circle_id] : []))),
  ];
  const [{ data: circles }, covers] = await Promise.all([
    circleIds.length
      ? supabase.from("circles").select("id, name, emoji").in("id", circleIds).returns<Circle[]>()
      : Promise.resolve({ data: [] as Circle[] }),
    signPhotoPaths(places.map((p) => p.cover_thumb)),
  ]);

  const circleOf = new Map((circles ?? []).map((c) => [c.id, c]));
  const audience = (circleId: string | null) => {
    const c = circleId ? circleOf.get(circleId) : null;
    return c ? `${c.emoji ?? "◯"} ${c.name}` : "Whole pack";
  };
  const photoCount = (n: number) => (n === 1 ? "1 photo" : `${n} photos`);
  const byAlbum = new Map(places.flatMap((p) => (p.album_id ? [[p.album_id, p] as const] : [])));
  const byEvent = new Map(places.flatMap((p) => (p.event_id ? [[p.event_id, p] as const] : [])));

  const entries: Entry[] = [
    ...(albums ?? []).map((a) => {
      const p = byAlbum.get(a.id);
      return {
        key: `album:${a.id}`,
        href: `/photos/${a.id}`,
        title: a.title,
        detail: `${audience(a.circle_id)} · ${photoCount(p?.photo_count ?? 0)}`,
        cover: p ? (covers.get(p.cover_thumb) ?? null) : null,
        latest: Date.parse(p?.latest_at ?? a.created_at),
      };
    }),
    ...(events ?? []).flatMap((e) => {
      const p = byEvent.get(e.id);
      if (!p) return [];
      return [
        {
          key: `event:${e.id}`,
          href: `/events/${e.id}#photos`,
          title: e.title,
          detail: `${audience(e.circle_id)} · ${formatDay(e.starts_at)} · ${photoCount(p.photo_count)}`,
          cover: covers.get(p.cover_thumb) ?? null,
          latest: Date.parse(p.latest_at),
        },
      ];
    }),
  ].sort((a, b) => b.latest - a.latest);

  const share = Math.min(1, space.used / space.limit);

  return (
    <>
      {entries.length === 0 ? (
        <p className="text-muted">
          No photos yet. Add some from an event&apos;s page, or make an album for photos that aren&apos;t from one
          event.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
          {entries.map((e) => (
            <li key={e.key}>
              <Link href={e.href} className="flex items-center gap-3 p-3">
                <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-sm bg-line text-muted">
                  {e.cover ? (
                    <img src={e.cover} alt="" loading="lazy" className="size-full object-cover" />
                  ) : (
                    <PhotoIcon className="size-7" />
                  )}
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate font-semibold">{e.title}</span>
                  <span className="text-xs text-muted">{e.detail}</span>
                </span>
                <span className="text-muted" aria-hidden>
                  ›
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <section className="flex flex-col gap-1.5">
        <p className="text-xs text-muted">
          Photo space: {formatBytes(space.used)} of {formatBytes(space.limit)} used
        </p>
        <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
          <div className={`h-full ${share > 0.9 ? "bg-danger" : "bg-forest"}`} style={{ width: `${share * 100}%` }} />
        </div>
      </section>
    </>
  );
}
