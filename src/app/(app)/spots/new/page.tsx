import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { myCircles } from "../../events/data";
import { SpotForm } from "../spot-form";
import { createSpot } from "../actions";
import { spotAudienceOptions } from "../data";

export const metadata: Metadata = { title: "New spot" };

export default function NewSpotPage() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <nav>
        <Link href="/spots" className="text-sm font-semibold underline">
          ‹ All spots
        </Link>
      </nav>
      <h1 className="display text-4xl">New spot</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <NewSpotForm />
      </Suspense>
    </main>
  );
}

async function NewSpotForm() {
  const me = await requireMember();
  const circles = await myCircles(me.id);
  const audiences = spotAudienceOptions(circles);
  return (
    <SpotForm
      action={createSpot}
      // Shared with a circle by default: the first one in the list, or
      // Everyone for someone in no circles.
      initial={{ name: "", kind: "fishing", audience: audiences[0].value, notes: "", lat: null, lng: null, months: [] }}
      audiences={audiences}
      submitLabel="Save spot"
      offline={{ memberId: me.id }}
    />
  );
}
