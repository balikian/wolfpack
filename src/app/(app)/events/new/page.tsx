import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { SITE_TIME_ZONE_LABEL } from "@/lib/time";
import { EventForm } from "../event-form";
import { createEvent } from "../actions";
import { loadPlaceHistory, myCircles } from "../data";
import { audienceOptions, blankEvent, kindOptions } from "../form-options";

export const metadata: Metadata = { title: "New event" };

export default function NewEventPage({ searchParams }: PageProps<"/events/new">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <nav>
        <Link href="/events" className="text-sm font-semibold underline">
          ‹ All events
        </Link>
      </nav>
      <h1 className="display text-4xl">New event</h1>
      <Suspense fallback={<p>Loading…</p>}>
        <NewEventForm searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function NewEventForm({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireMember();
  const { circle } = await searchParams;
  const [circles, history] = await Promise.all([myCircles(me.id), loadPlaceHistory()]);
  // "Add event" on a circle's page opens this with ?circle=<id>: start with
  // that circle picked, if it's one of yours.
  const audience = typeof circle === "string" && circles.some((c) => c.id === circle) ? circle : "everyone";
  return (
    <EventForm
      action={createEvent}
      initial={{ ...blankEvent, audience }}
      isNew
      kinds={kindOptions}
      audiences={audienceOptions(circles)}
      timeZoneLabel={SITE_TIME_ZONE_LABEL}
      submitLabel="Create event"
      history={history}
    />
  );
}
