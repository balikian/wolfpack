import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { directionsUrl } from "@/lib/events";
import { formatDay } from "@/lib/time";
import { SPOT_COLUMNS, SPOT_KINDS, type SpotRow } from "@/lib/spots";
import { MapView } from "@/components/map-view";
import { ActionButton } from "@/components/action-button";
import { deleteSpot } from "../actions";
import { audienceLabel, circlesById } from "../data";

export const metadata: Metadata = { title: "Spot" };

export default function SpotPage({ params }: PageProps<"/spots/[id]">) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-xl flex-col gap-6 px-4 py-6">
      <nav>
        <Link href="/spots" className="text-sm font-semibold underline">
          ‹ All spots
        </Link>
      </nav>
      <Suspense fallback={<p>Loading…</p>}>
        <SpotContent params={params} />
      </Suspense>
    </main>
  );
}

async function SpotContent({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  await connection();

  const supabase = await createClient();
  // A spot this person can't see comes back empty, the same as one that
  // doesn't exist.
  const { data: spot } = await supabase.from("spots").select(SPOT_COLUMNS).eq("id", id).maybeSingle<SpotRow>();
  if (!spot) notFound();

  const [circles, { data: author }] = await Promise.all([
    circlesById([spot.circle_id]),
    spot.created_by
      ? supabase.from("members").select("display_name").eq("id", spot.created_by).maybeSingle<{ display_name: string }>()
      : Promise.resolve({ data: null }),
  ]);
  const circle = spot.circle_id ? circles.get(spot.circle_id) : null;
  const kind = SPOT_KINDS[spot.kind];
  const canEdit = spot.created_by === me.id || me.role === "admin";
  const coords = `${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}`;

  return (
    <>
      <header className="flex items-center gap-3">
        <span className="text-4xl" aria-hidden>
          {kind.emoji}
        </span>
        <div className="flex min-w-0 flex-col">
          <h1 className="text-3xl font-black tracking-wide break-words">{spot.name}</h1>
          <p className="text-sm text-muted">
            {kind.label} · {audienceLabel(circle)}
          </p>
        </div>
      </header>

      <p className="rounded-md border border-line bg-card p-3 text-sm">
        {circle
          ? `Only people in ${circle.name} can see this spot. Please don't share where it is outside the circle.`
          : "Everyone in the pack can see this spot."}
      </p>

      <section className="flex flex-col gap-2">
        <MapView
          label={`Map showing ${spot.name}`}
          points={[{ lat: spot.lat, lng: spot.lng, label: spot.name, color: circle ? "forest" : "blaze" }]}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span className="text-muted">
            <span className="sr-only">Coordinates: </span>
            {coords}
          </span>
          <a
            href={directionsUrl(spot.lat, spot.lng)}
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold underline"
          >
            Directions ↗
          </a>
        </div>
      </section>

      {spot.notes && (
        <section className="flex flex-col gap-2">
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted">Notes</h2>
          <p className="whitespace-pre-wrap break-words">{spot.notes}</p>
        </section>
      )}

      <p className="text-sm text-muted">
        Added by {spot.created_by === me.id ? "you" : (author?.display_name ?? "a former member")} on{" "}
        {formatDay(spot.created_at)}.
      </p>

      {canEdit && (
        <section className="flex flex-wrap items-start gap-3">
          <Link
            href={`/spots/${spot.id}/edit`}
            className="inline-flex min-h-9 items-center rounded-md border border-line px-3 text-sm font-semibold"
          >
            Edit spot
          </Link>
          <ActionButton
            action={deleteSpot.bind(null, spot.id)}
            label="Delete spot"
            pendingLabel="Deleting…"
            variant="danger"
            confirmText={`Delete ${spot.name}? This can't be undone.`}
          />
        </section>
      )}
    </>
  );
}
