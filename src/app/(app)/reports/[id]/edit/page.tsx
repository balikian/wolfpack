import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { siteDay } from "@/lib/time";
import { REPORT_COLUMNS, formValuesFrom, type TripReport } from "@/lib/trip-reports";
import { kindOptions } from "../../../events/form-options";
import { loadPhotos, loadPhotoSpace } from "@/lib/photos";
import { ReportForm } from "../../report-form";
import { updateReport } from "../../actions";

export const metadata: Metadata = { title: "Edit trip report" };

export default function EditReportPage({ params }: PageProps<"/reports/[id]/edit">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <Suspense fallback={<p>Loading…</p>}>
        <EditReport params={params} />
      </Suspense>
    </main>
  );
}

async function EditReport({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  await connection();

  const supabase = await createClient();
  const { data: report } = await supabase.from("trip_reports").select(REPORT_COLUMNS).eq("id", id).maybeSingle<TripReport>();
  if (!report) notFound();
  const canEdit = report.author_id === me.id || me.role === "admin";
  const place = report.event_id ? { eventId: report.event_id } : report.album_id ? { albumId: report.album_id } : null;
  const [existing, space, { data: picks }] = await Promise.all([
    place ? loadPhotos(place, me) : Promise.resolve([]),
    loadPhotoSpace(),
    supabase.from("trip_report_photos").select("photo_id").eq("report_id", id).returns<{ photo_id: string }[]>(),
  ]);

  return (
    <>
      <nav>
        <Link href={`/reports/${report.id}`} className="text-sm font-semibold underline">
          ‹ {report.title}
        </Link>
      </nav>
      <h1 className="display text-4xl">Edit trip report</h1>
      {canEdit ? (
        <ReportForm
          // Pages are kept as they were left; after a save, start from what was saved.
          key={report.updated_at}
          action={updateReport.bind(null, report.id)}
          initial={formValuesFrom(report)}
          kind={report.event_id ? report.kind : undefined}
          // An event's report keeps the event's kind and date; a standalone
          // one can change them, but not who can see it.
          trip={report.event_id ? null : { kinds: kindOptions, audiences: null, today: siteDay(new Date()) }}
          photos={{
            meId: me.id,
            full: space.used >= space.limit,
            existing,
            existingLabel: report.event_id ? "the event's photos" : "the album",
            picked: (picks ?? []).map((p) => p.photo_id),
          }}
          submitLabel="Save"
        />
      ) : (
        <p>Only the person who wrote this report or an admin can edit it.</p>
      )}
    </>
  );
}
