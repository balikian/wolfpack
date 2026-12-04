import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { SPOT_COLUMNS, type SpotRow } from "@/lib/spots";
import { myCircles } from "../../../events/data";
import { SpotForm } from "../../spot-form";
import { updateSpot } from "../../actions";
import { spotAudienceOptions } from "../../data";

export const metadata: Metadata = { title: "Edit spot" };

export default function EditSpotPage({ params }: PageProps<"/spots/[id]/edit">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <h1 className="display text-4xl">Edit spot</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <EditContent params={params} />
      </Suspense>
    </main>
  );
}

async function EditContent({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember();
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const supabase = await createClient();
  const { data: spot } = await supabase.from("spots").select(SPOT_COLUMNS).eq("id", id).maybeSingle<SpotRow>();
  if (!spot) notFound();
  if (spot.created_by !== me.id && me.role !== "admin") notFound();

  // Anyone who can see a circle's spot is in that circle, so its circle is
  // always in this menu.
  const circles = await myCircles(me.id);
  return (
    <>
      <nav>
        <Link href={`/spots/${id}`} className="text-sm font-semibold underline">
          ‹ Back to the spot
        </Link>
      </nav>
      <SpotForm
        action={updateSpot.bind(null, id)}
        initial={{
          name: spot.name,
          kind: spot.kind,
          audience: spot.circle_id ?? "everyone",
          notes: spot.notes ?? "",
          lat: spot.lat,
          lng: spot.lng,
          months: spot.good_months ?? [],
        }}
        audiences={spotAudienceOptions(circles)}
        submitLabel="Save changes"
      />
    </>
  );
}
