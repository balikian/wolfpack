import { Suspense } from "react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { EVENT_KINDS, type EventKind } from "@/lib/events";
import { formatDay, siteDay } from "@/lib/time";
import { CONDITIONS, type ConditionKey, type ReportFormValues } from "@/lib/trip-reports";
import { loadPhotos, loadPhotoSpace } from "@/lib/photos";
import { myCircles } from "../../events/data";
import { audienceOptions, kindOptions } from "../../events/form-options";
import { ReportForm } from "../report-form";
import { createReport } from "../actions";

export const metadata: Metadata = { title: "Write a trip report" };

const blank = (today: string): ReportFormValues => ({
  kind: "hike",
  trip_date: today,
  audience: "everyone",
  title: "",
  place_name: "",
  body: "",
  conditions: Object.fromEntries(CONDITIONS.map((c) => [c.key, ""])) as Record<ConditionKey, string>,
  miles: "",
  gain_ft: "",
  hours: "",
  minutes: "",
  difficulty: "",
  rating: "",
  haul: "",
});

export default function NewReportPage({ searchParams }: PageProps<"/reports/new">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <Suspense fallback={<p>Loading…</p>}>
        <NewReport searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function NewReport({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const me = await requireMember();
  const eventId = (await searchParams).event;
  await connection();
  const now = new Date();
  const today = siteDay(now);

  // About an event: its kind, date and audience come with it.
  if (typeof eventId === "string") {
    if (!isUuid(eventId)) notFound();
    const supabase = await createClient();
    const [{ data: event }, { data: existing }, eventPhotos, space] = await Promise.all([
      supabase
        .from("events")
        .select("id, kind, title, starts_at, location_name")
        .eq("id", eventId)
        .maybeSingle<{ id: string; kind: EventKind; title: string; starts_at: string; location_name: string | null }>(),
      supabase.from("trip_reports").select("id").eq("event_id", eventId).maybeSingle<{ id: string }>(),
      loadPhotos({ eventId }, me),
      loadPhotoSpace(),
    ]);
    if (!event) notFound();
    if (existing) redirect(`/reports/${existing.id}`);
    const kind = EVENT_KINDS[event.kind];

    return (
      <>
        <nav>
          <Link href={`/events/${event.id}`} className="text-sm font-semibold underline">
            ‹ {event.title}
          </Link>
        </nav>
        <header className="flex flex-col gap-1">
          <h1 className="display text-4xl">Trip report</h1>
          <p className="text-sm text-muted">
            {kind.emoji} {event.title} · {formatDay(event.starts_at, now)}. Everyone who can see the event can read it.
          </p>
        </header>
        {Date.parse(event.starts_at) > now.getTime() ? (
          <p>A trip report can be written once the event has started.</p>
        ) : (
          <ReportForm
            // Pages are kept as they were left: a different trip gets a fresh form.
            key={event.id}
            action={createReport.bind(null, event.id)}
            initial={{ ...blank(today), kind: event.kind, title: event.title, place_name: event.location_name ?? "" }}
            kind={event.kind}
            trip={null}
            photos={{
              meId: me.id,
              full: space.used >= space.limit,
              existing: eventPhotos,
              existingLabel: "the event's photos",
            }}
            submitLabel="Post report"
          />
        )}
      </>
    );
  }

  const [circles, space] = await Promise.all([myCircles(me.id), loadPhotoSpace()]);
  return (
    <>
      <nav>
        <Link href="/reports" className="text-sm font-semibold underline">
          ‹ All trip reports
        </Link>
      </nav>
      <header className="flex flex-col gap-1">
        <h1 className="display text-4xl">Trip report</h1>
        <p className="text-sm text-muted">
          For a trip that wasn&apos;t a Wolfpack event. For one that was, write it from the event&apos;s page.
        </p>
      </header>
      <ReportForm
        key="standalone"
        action={createReport.bind(null, null)}
        initial={blank(today)}
        trip={{ kinds: kindOptions, audiences: audienceOptions(circles), today }}
        photos={{ meId: me.id, full: space.used >= space.limit, existing: [], existingLabel: "the album" }}
        submitLabel="Post report"
      />
    </>
  );
}
