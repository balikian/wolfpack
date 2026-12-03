import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { MapView } from "@/components/map-view";
import { SPOT_COLUMNS, SPOT_KINDS, type SpotRow } from "@/lib/spots";
import { audienceLabel, circlesById } from "./data";
import { QueuedSpots } from "./queued-spots";

export const metadata: Metadata = { title: "Spots" };

export default function SpotsPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-6 px-4 py-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-3xl font-black uppercase tracking-wide">Spots</h1>
        <Link href="/" className="text-sm font-semibold underline">
          Home
        </Link>
      </header>
      <Suspense fallback={<p>Loading…</p>}>
        <SpotsContent />
      </Suspense>
    </main>
  );
}

async function SpotsContent() {
  await requireMember();
  const supabase = await createClient();
  // Row-level security returns only spots this person may see.
  const { data } = await supabase.from("spots").select(SPOT_COLUMNS).order("name").returns<SpotRow[]>();
  const spots = data ?? [];
  const circles = await circlesById(spots.map((s) => s.circle_id));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-muted">
          Fishing holes, mushroom patches and other places worth coming back to. You see the spots
          shared with Everyone and with your circles.
        </p>
        <Link
          href="/spots/new"
          className="inline-flex min-h-11 items-center rounded-md bg-blaze px-4 font-semibold text-on-blaze"
        >
          New spot
        </Link>
      </div>

      <QueuedSpots />

      {spots.length === 0 ? (
        <p className="text-muted">No spots yet. Add the first one.</p>
      ) : (
        <>
          <MapView
            tall
            label={`Map of ${spots.length} spots. Tap a pin to open it.`}
            points={spots.map((s) => ({
              lat: s.lat,
              lng: s.lng,
              label: `${SPOT_KINDS[s.kind].emoji} ${s.name}`,
              color: s.circle_id ? "forest" : "blaze",
              href: `/spots/${s.id}`,
            }))}
          />
          <p className="-mt-4 text-xs text-muted">
            Orange pins are shared with Everyone, green ones with a circle.
          </p>
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
            {spots.map((s) => (
              <li key={s.id}>
                <Link href={`/spots/${s.id}`} className="flex items-center gap-3 p-3">
                  <span className="w-8 text-center text-2xl" aria-hidden>
                    {SPOT_KINDS[s.kind].emoji}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate font-semibold">{s.name}</span>
                    <span className="text-xs text-muted">
                      {SPOT_KINDS[s.kind].label} · {audienceLabel(s.circle_id ? circles.get(s.circle_id) : null)}
                    </span>
                  </span>
                  <span className="text-muted" aria-hidden>
                    ›
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
