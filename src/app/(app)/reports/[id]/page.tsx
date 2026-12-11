import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid, type Circle } from "@/lib/circles";
import { EVENT_KINDS } from "@/lib/events";
import { dayStartIso, formatDay, formatTime } from "@/lib/time";
import {
  CONDITIONS,
  REPORT_COLUMNS,
  reportSections,
  stars,
  statsLine,
  storyParts,
  type TripReport,
} from "@/lib/trip-reports";
import { loadCommentPhotos, loadPhotos } from "@/lib/photos";
import { PostPhotos } from "@/components/photos/post-photos";
import type { PhotoPlace } from "@/lib/photo-types";
import { fullName } from "@/lib/names";
import { avatarUrl } from "@/lib/avatars";
import { Avatar } from "@/components/avatar";
import { ActionButton } from "@/components/action-button";
import { MarkSeen } from "@/components/unread";
import { StoryView, type StoryPiece } from "./story-view";
import { CommentForm } from "./comment-form";
import { deleteComment, deleteReport } from "../actions";

export const metadata: Metadata = { title: "Trip report" };

type MemberRow = { id: string; display_name: string; pack_name: string | null; avatar_path: string | null };
type Comment = { id: string; author_id: string | null; body: string; created_at: string; photo_count: number };

export default function ReportPage({ params, searchParams }: PageProps<"/reports/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <nav>
        <Link href="/reports" className="text-sm font-semibold underline">
          ‹ All trip reports
        </Link>
      </nav>
      <Suspense fallback={<p>Loading…</p>}>
        <ReportContent params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ReportContent({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireMember();
  const { id } = await params;
  // Photos picked while writing it that didn't upload (see report-form.tsx).
  const missed = Number((await searchParams).missed) || 0;
  if (!isUuid(id)) notFound();
  await connection();
  const now = new Date();

  const supabase = await createClient();
  // A report this person can't see comes back empty, like one that doesn't exist.
  const { data: report } = await supabase
    .from("trip_reports")
    .select(REPORT_COLUMNS)
    .eq("id", id)
    .maybeSingle<TripReport>();
  if (!report) notFound();

  const canEdit = report.author_id === me.id || me.role === "admin";
  const place: PhotoPlace | null = report.event_id
    ? { eventId: report.event_id }
    : report.album_id
      ? { albumId: report.album_id }
      : null;

  const [{ data: members }, { data: circle }, { data: event }, placePhotos, { data: picks }, { data: comments }] =
    await Promise.all([
      supabase.from("members").select("id, display_name, pack_name, avatar_path").returns<MemberRow[]>(),
      report.circle_id
        ? supabase.from("circles").select("id, name, emoji, kind").eq("id", report.circle_id).maybeSingle<Circle>()
        : Promise.resolve({ data: null }),
      report.event_id
        ? supabase
            .from("events")
            .select("id, title")
            .eq("id", report.event_id)
            .maybeSingle<{ id: string; title: string }>()
        : Promise.resolve({ data: null }),
      place ? loadPhotos(place, me) : Promise.resolve([]),
      supabase.from("trip_report_photos").select("photo_id").eq("report_id", id).returns<{ photo_id: string }[]>(),
      supabase
        .from("trip_report_comments")
        .select("id, author_id, body, created_at, photo_count")
        .eq("report_id", id)
        .order("created_at")
        .returns<Comment[]>(),
    ]);

  const commentPhotos = await loadCommentPhotos((comments ?? []).filter((c) => c.photo_count > 0).map((c) => c.id));
  const byId = new Map((members ?? []).map((m) => [m.id, m]));
  const author = report.author_id ? byId.get(report.author_id) : undefined;
  // The story's photos, where they were put. Deleting is done from the album, not here.
  const photoById = new Map(placePhotos.map((p) => [p.id, { ...p, canDelete: false }]));
  const pieces: StoryPiece[] = storyParts(report.body).flatMap((part): StoryPiece[] => {
    if ("text" in part) return [part];
    const photo = photoById.get(part.photoId);
    return photo ? [{ photo }] : [];
  });
  // Photos added to the report before they went in the story: at the end.
  const placed = new Set(pieces.flatMap((p) => ("photo" in p ? [p.photo.id] : [])));
  for (const { photo_id } of picks ?? []) {
    const photo = photoById.get(photo_id);
    if (photo && !placed.has(photo_id)) pieces.push({ photo });
  }
  const kind = EVENT_KINDS[report.kind];
  const sections = reportSections(report.kind);
  const stats = statsLine(report);
  const conditions = CONDITIONS.filter((c) => report[c.key]);
  const edited = Date.parse(report.updated_at) - Date.parse(report.created_at) > 10 * 60 * 1000;

  return (
    <>
      <MarkSeen place="report" id={report.id} />
      <header className="flex flex-col gap-2" style={{ "--c": kind.color } as React.CSSProperties}>
        <span className="blaze">
          {kind.label} · {circle ? `${circle.emoji ?? "◯"} ${circle.name}` : "Whole pack"}
        </span>
        <h1 className="display text-5xl break-words">{report.title}</h1>
        <p className="font-semibold">
          {formatDay(dayStartIso(report.trip_date), now)}
          {report.place_name && ` · ${report.place_name}`}
        </p>
        <div className="flex items-center gap-2 text-sm">
          {author && <Avatar name={author.display_name} url={avatarUrl(author.avatar_path)} size={28} />}
          <span>
            By {author ? fullName(author) : "someone no longer here"}
            <span className="text-muted">
              {" "}
              · {formatDay(report.created_at, now)}
              {edited && " (edited)"}
            </span>
          </span>
        </div>
        {event && (
          <p className="text-sm">
            From the event{" "}
            <Link href={`/events/${event.id}`} className="font-semibold underline">
              {event.title}
            </Link>
          </p>
        )}
      </header>

      {(report.rating !== null || stats) && (
        <section className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-line bg-card p-3">
          {report.rating !== null && (
            <span
              className="text-xl leading-none tracking-wider text-gold"
              aria-label={`${report.rating} out of 5 stars`}
            >
              {stars(report.rating)}
            </span>
          )}
          {stats && <span className="font-semibold">{stats}</span>}
        </section>
      )}

      {missed > 0 && (
        <p role="alert" className="text-sm text-danger">
          {missed === 1 ? "1 photo" : `${missed} photos`} didn&apos;t upload. Edit the report to add{" "}
          {missed === 1 ? "it" : "them"} again.
        </p>
      )}

      <StoryView pieces={pieces} />

      {conditions.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="label">Conditions</h2>
          <dl className="flex flex-col divide-y divide-line rounded-md border border-line bg-card">
            {conditions.map((c) => (
              <div key={c.key} className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:gap-3">
                <dt className="shrink-0 text-sm font-semibold sm:w-36">{c.label}</dt>
                <dd className="whitespace-pre-wrap break-words">{report[c.key]}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      {report.haul && (
        <section className="flex flex-col gap-2">
          <h2 className="label">{sections.haul ?? "Haul"}</h2>
          <p className="whitespace-pre-wrap break-words rounded-md border border-line bg-card p-3">{report.haul}</p>
        </section>
      )}

      {/* Comment notifications open #comments. */}
      <section id="comments" className="flex scroll-mt-20 flex-col gap-3">
        <h2 className="label">Comments{comments?.length ? ` (${comments.length})` : ""}</h2>
        {comments?.length ? (
          <ul className="flex flex-col gap-3">
            {comments.map((c) => {
              const who = c.author_id ? byId.get(c.author_id) : undefined;
              return (
                <li key={c.id} className="flex gap-2.5">
                  <Avatar name={who?.display_name ?? "?"} url={avatarUrl(who?.avatar_path ?? null)} size={32} />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <p className="text-sm">
                      <span className="font-semibold">{who ? fullName(who) : "Someone no longer here"}</span>
                      <span className="text-muted">
                        {" "}
                        · {formatDay(c.created_at, now)}, {formatTime(c.created_at)}
                      </span>
                    </p>
                    {c.body && <p className="whitespace-pre-wrap break-words">{c.body}</p>}
                    {c.photo_count > 0 && (
                      <PostPhotos photos={commentPhotos.get(c.id) ?? []} expected={c.photo_count} />
                    )}
                  </div>
                  {(c.author_id === me.id || me.role === "admin") && (
                    <ActionButton
                      action={deleteComment.bind(null, c.id)}
                      label="Delete"
                      pendingLabel="Deleting…"
                      variant="danger"
                      confirmText="Delete this comment?"
                    />
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-muted">No comments yet.</p>
        )}
        <CommentForm reportId={report.id} meId={me.id} />
      </section>

      {canEdit && (
        <section className="flex flex-wrap items-start gap-2">
          <Link
            href={`/reports/${report.id}/edit`}
            className="inline-flex min-h-9 items-center rounded-md border border-line px-3 text-sm font-semibold"
          >
            Edit
          </Link>
          <ActionButton
            action={deleteReport.bind(null, report.id)}
            label="Delete"
            pendingLabel="Deleting…"
            variant="danger"
            confirmText={`Delete "${report.title}"? Its comments go with it. Its photos stay in ${
              report.event_id ? "the event's album" : "its album"
            }. This can't be undone.`}
          />
        </section>
      )}
    </>
  );
}
