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
import { MONTHS, SPOT_COLUMNS, SPOT_KINDS, describeMonths, type SpotRow } from "@/lib/spots";
import { CopyButton } from "@/components/copy-button";
import { NavIcon } from "@/components/icons";
import { MapView } from "@/components/map-view";
import { ActionButton } from "@/components/action-button";
import { deleteSpot } from "../actions";
import { audienceLabel, circlesById } from "../data";
import { fullName, greetingName } from "@/lib/names";

export const metadata: Metadata = { title: "Spot" };

export default function SpotPage({ params }: PageProps<"/spots/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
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
      ? supabase
          .from("members")
          .select("display_name, pack_name")
          .eq("id", spot.created_by)
          .maybeSingle<{ display_name: string; pack_name: string | null }>()
      : Promise.resolve({ data: null }),
  ]);
  const circle = spot.circle_id ? circles.get(spot.circle_id) : null;
  const kind = SPOT_KINDS[spot.kind];
  const canEdit = spot.created_by === me.id || me.role === "admin";
  const coords = `${spot.lat.toFixed(5)}, ${spot.lng.toFixed(5)}`;

  const addedBy = spot.created_by === me.id ? "you" : (author ? fullName(author) : "a former member");
  const notesBy = spot.created_by === me.id ? "Your" : author ? `${greetingName(author)}'s` : "The";
  const months = new Set(spot.good_months ?? []);
  const season = describeMonths(spot.good_months ?? []);

  return (
    <>
      <header className="flex items-start justify-between gap-3" style={{ "--c": kind.color } as React.CSSProperties}>
        <div className="flex min-w-0 flex-col gap-1.5">
          <span className="blaze">
            {kind.emoji} {circle?.kind === "secret" ? `Secret ${kind.label.toLowerCase()} spot` : kind.label}
          </span>
          <h1 className="display text-5xl break-words">{spot.name}</h1>
          <span className="text-sm text-muted">
            Added by {addedBy} on {formatDay(spot.created_at)}
          </span>
        </div>
        {circle ? (
          <div className="stamp max-w-36 break-words" aria-label={`${circle.name} only`}>
            {circle.name}
            <br />
            only
          </div>
        ) : (
          <div className="stamp" aria-label="Whole pack">
            Whole
            <br />
            pack
          </div>
        )}
      </header>

      {circle && (
        <p className="text-sm text-muted">
          Only people in {audienceLabel(circle)} can see this spot. Please don&apos;t share where it is outside the
          circle.
        </p>
      )}

      <section className="flex flex-col gap-2">
        <MapView
          label={`Map showing ${spot.name}`}
          points={[{ lat: spot.lat, lng: spot.lng, label: spot.name, color: circle ? "forest" : "blaze" }]}
        />
        <p className="text-sm text-muted tabular-nums">
          <span className="sr-only">Coordinates: </span>
          {coords}
        </p>
        <div className="flex gap-2">
          <a
            href={directionsUrl(spot.lat, spot.lng)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-blaze px-4 font-semibold text-on-blaze"
          >
            <NavIcon />
            Directions
          </a>
          <CopyButton
            text={coords}
            label="Copy coords"
            done={circle ? "Copied. Keep it in the crew." : "Copied"}
            className="flex-1"
          />
        </div>
      </section>

      {months.size > 0 && (
        <section className="flex flex-col gap-1.5">
          <h2 className="label">When it&apos;s good</h2>
          <div className="grid grid-cols-12 gap-[3px]" role="img" aria-label={`Best ${season}`}>
            {MONTHS.map((m) => (
              <span
                key={m.n}
                className={`rounded-[3px] py-[3px] text-center text-[10px] leading-[1.3] font-bold ${
                  months.has(m.n) ? "bg-gold text-on-c" : "bg-soft text-muted"
                }`}
              >
                {m.short}
              </span>
            ))}
          </div>
          <p className="text-sm text-muted">{season}</p>
        </section>
      )}

      {spot.notes && (
        <section className="notebook">
          <span className="text-[11px] font-bold tracking-[0.1em] text-muted uppercase">{notesBy} notes</span>
          <p className="font-hand text-[21px] break-words whitespace-pre-wrap">{spot.notes}</p>
        </section>
      )}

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
