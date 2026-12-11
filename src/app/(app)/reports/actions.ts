"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/circles";
import { siteDay } from "@/lib/time";
import { ALBUM_TITLE_MAX, type PhotoPlace } from "@/lib/photo-types";
import { TEXT_MAX, markerOnLine, photoMarker, storyPhotoIds } from "@/lib/trip-reports";
import { parseReportForm, parseStandalone } from "@/lib/trip-reports-server";
import { notifyNewReport, notifyReportComment } from "@/lib/notify";
import { postPreview } from "@/lib/chat-types";
import { emptyPhotoTrashLater } from "@/lib/photos";
import { checkUploadedPhotos } from "@/lib/post-photos";
import type { UploadedPhoto } from "@/lib/photo-upload";

// Every write runs as the signed-in person, so row-level security decides
// (the trip_reports migration): anyone writes a report about an event they
// can see, or for Everyone or a circle they're in; the author or an admin
// edits it and deletes it; anyone who can see it comments.
//
// A report's photos are the ones placed in its story (see "Photos in the
// story" in trip-reports.ts); trip_report_photos is kept in step with the
// story on every save.

export type FormResult = { error: string | null };

/** The saved report's id, so the form can upload its new photos before moving on. */
export type CreateResult = FormResult & { reportId?: string };

type Db = Awaited<ReturnType<typeof createClient>>;

/** Makes trip_report_photos match the photos in the story. */
async function syncReportPhotos(supabase: Db, reportId: string, body: string): Promise<void> {
  const want = new Set(storyPhotoIds(body));
  const { data: current, error: readError } = await supabase
    .from("trip_report_photos")
    .select("photo_id")
    .eq("report_id", reportId)
    .returns<{ photo_id: string }[]>();
  if (readError) {
    console.error("syncReportPhotos read failed", readError);
    return;
  }
  const had = new Set((current ?? []).map((c) => c.photo_id));
  const drop = [...had].filter((id) => !want.has(id));
  const add = [...want].filter((id) => !had.has(id));
  if (drop.length) {
    const { error } = await supabase.from("trip_report_photos").delete().eq("report_id", reportId).in("photo_id", drop);
    if (error) console.error("syncReportPhotos delete failed", error);
  }
  // One at a time: a photo that doesn't belong to the report (refused) doesn't stop the rest.
  for (const photo_id of add) {
    const { error } = await supabase.from("trip_report_photos").insert({ report_id: reportId, photo_id });
    if (error) console.error("syncReportPhotos insert failed", photo_id, error);
  }
}

function writeError(error: { code?: string; message?: string }): string {
  if (error.code === "23505") return "This event already has a trip report. Add yours as a comment on it.";
  // The database's own words for its rules (dates, events that haven't started).
  if (error.code === "P0001" && error.message) return error.message;
  if (error.code === "42501") return "You can't post a report there. Pick Everyone or a circle you're in.";
  return "Couldn't save the report. Try again.";
}

/**
 * A new report: about an event (eventId), or standalone (null). New photos
 * in its story are uploaded by the form afterwards (finishReportPhotos).
 */
export async function createReport(
  eventId: string | null,
  _prev: FormResult,
  formData: FormData,
): Promise<CreateResult> {
  const me = await requireMember();
  const supabase = await createClient();

  let row: Record<string, unknown>;
  if (eventId !== null) {
    if (!isUuid(eventId)) return { error: "That event doesn't exist." };
    const { data: event } = await supabase
      .from("events")
      .select("kind, starts_at")
      .eq("id", eventId)
      .maybeSingle<{ kind: string; starts_at: string }>();
    if (!event) return { error: "That event doesn't exist." };
    const parsed = parseReportForm(formData, event.kind);
    if (!parsed.ok) return { error: parsed.error };
    // The database copies the kind, date and audience from the event.
    row = { ...parsed.fields, event_id: eventId, kind: event.kind, trip_date: siteDay(new Date(event.starts_at)) };
  } else {
    const trip = parseStandalone(formData, new Date());
    if (!trip.ok) return { error: trip.error };
    const parsed = parseReportForm(formData, trip.fields.kind);
    if (!parsed.ok) return { error: parsed.error };
    row = { ...parsed.fields, ...trip.fields };
  }

  const { data, error } = await supabase
    .from("trip_reports")
    .insert({ ...row, author_id: me.id })
    .select("id")
    .single<{ id: string }>();
  if (error) {
    console.error("createReport failed", error);
    return { error: writeError(error) };
  }

  await syncReportPhotos(supabase, data.id, String(row.body));

  after(() => notifyNewReport(data.id, me.id));
  return { error: null, reportId: data.id };
}

export async function updateReport(reportId: string, _prev: FormResult, formData: FormData): Promise<CreateResult> {
  await requireMember();
  if (!isUuid(reportId)) return { error: "That report doesn't exist." };
  const supabase = await createClient();
  const { data: report } = await supabase
    .from("trip_reports")
    .select("event_id, kind, album_id, title")
    .eq("id", reportId)
    .maybeSingle<{ event_id: string | null; kind: string; album_id: string | null; title: string }>();
  if (!report) return { error: "That report doesn't exist." };

  let changes: Record<string, unknown>;
  if (report.event_id) {
    const parsed = parseReportForm(formData, report.kind);
    if (!parsed.ok) return { error: parsed.error };
    changes = parsed.fields;
  } else {
    const trip = parseStandalone(formData, new Date());
    if (!trip.ok) return { error: trip.error };
    const parsed = parseReportForm(formData, trip.fields.kind);
    if (!parsed.ok) return { error: parsed.error };
    // Who can see a standalone report is fixed when it's made.
    changes = { ...parsed.fields, kind: trip.fields.kind, trip_date: trip.fields.trip_date };
  }

  const { data, error } = await supabase.from("trip_reports").update(changes).eq("id", reportId).select("id");
  if (error) {
    console.error("updateReport failed", error);
    return { error: writeError(error) };
  }
  if (!data?.length) return { error: "Only the person who wrote this report or an admin can edit it." };
  await syncReportPhotos(supabase, reportId, String(changes.body));

  // Its album is named after it. (Only the album's maker or an admin can
  // rename it; if that's someone else, it keeps its name.)
  const title = String(changes.title);
  if (report.album_id && title !== report.title) {
    await supabase
      .from("albums")
      .update({ title: title.slice(0, ALBUM_TITLE_MAX) })
      .eq("id", report.album_id);
  }
  return { error: null, reportId };
}

export async function deleteReport(reportId: string): Promise<FormResult> {
  await requireMember();
  if (!isUuid(reportId)) return { error: "That report doesn't exist." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("trip_reports").delete().eq("id", reportId).select("id");
  if (error || !data?.length) return { error: "Couldn't delete the report." };
  redirect("/reports");
}

/**
 * Where a report's new photos go: its event's album, or its own album
 * (made now, the first time). Only for the report's author or an admin.
 */
export async function reportPhotoPlace(reportId: string): Promise<{ place: PhotoPlace } | { error: string }> {
  const me = await requireMember();
  if (!isUuid(reportId)) return { error: "That report doesn't exist." };
  const supabase = await createClient();
  const { data: r } = await supabase
    .from("trip_reports")
    .select("event_id, album_id, circle_id, author_id, title")
    .eq("id", reportId)
    .maybeSingle<{
      event_id: string | null;
      album_id: string | null;
      circle_id: string | null;
      author_id: string | null;
      title: string;
    }>();
  if (!r) return { error: "That report doesn't exist." };
  if (r.author_id !== me.id && me.role !== "admin") return { error: "Only the person who wrote it can add photos." };
  if (r.event_id) return { place: { eventId: r.event_id } };
  if (r.album_id) return { place: { albumId: r.album_id } };

  const { data: album, error } = await supabase
    .from("albums")
    .insert({ title: r.title.slice(0, ALBUM_TITLE_MAX), circle_id: r.circle_id, created_by: me.id })
    .select("id")
    .single<{ id: string }>();
  if (error) {
    console.error("making a report's album failed", error);
    return { error: "Couldn't make an album for the photos. Try again." };
  }
  const { error: linkError } = await supabase.from("trip_reports").update({ album_id: album.id }).eq("id", reportId);
  if (linkError) {
    console.error("linking a report's album failed", linkError);
    await supabase.from("albums").delete().eq("id", album.id);
    return { error: "Couldn't make an album for the photos. Try again." };
  }
  return { place: { albumId: album.id } };
}

/**
 * After the form uploads a report's new photos: puts each one in the story
 * in place of its "[photo:new-<n>]" line (`uploaded` maps "new-<n>" to the
 * photo's id), and drops the lines of any that didn't upload.
 */
export async function finishReportPhotos(reportId: string, uploaded: Record<string, string>): Promise<FormResult> {
  await requireMember();
  const entries = Object.entries(uploaded ?? {});
  if (!isUuid(reportId) || entries.length > 500 || !entries.every(([k, v]) => /^new-\d+$/.test(k) && isUuid(v))) {
    return { error: "Couldn't add those photos." };
  }
  const supabase = await createClient();
  const { data: report } = await supabase
    .from("trip_reports")
    .select("body")
    .eq("id", reportId)
    .maybeSingle<{ body: string }>();
  if (!report) return { error: "That report doesn't exist." };

  const ids = new Map(entries);
  const body = report.body
    .split("\n")
    .flatMap((line) => {
      const marker = markerOnLine(line);
      if (!marker?.startsWith("new-")) return [line];
      const id = ids.get(marker);
      return id ? [photoMarker(id)] : [];
    })
    .join("\n");
  const { data, error } = await supabase.from("trip_reports").update({ body }).eq("id", reportId).select("id");
  if (error || !data?.length) {
    console.error("finishReportPhotos failed", error);
    return { error: "The photos uploaded, but couldn't be put in the story. Edit the report to add them." };
  }
  await syncReportPhotos(supabase, reportId, body);
  refresh();
  return { error: null };
}

/**
 * Adds a comment, with any photos whose files the browser has already
 * uploaded. The comment and its photos are added together, or not at all.
 */
export async function addComment(reportId: string, text: string, uploaded: UploadedPhoto[] = []): Promise<FormResult> {
  const me = await requireMember();
  if (!isUuid(reportId)) return { error: "That report doesn't exist." };
  const body = String(text ?? "").trim();
  const photos = checkUploadedPhotos(uploaded, me.id);
  if (!photos) return { error: "Those photos didn't come through. Try again." };
  if (!body && photos.length === 0) return { error: "Write something or add a photo first." };
  if (body.length > TEXT_MAX.comment) return { error: "Keep it under 4,000 characters." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("post_report_comment", { report: reportId, body, photos });
  if (error) {
    if (error.code === "P0001") return { error: error.message };
    console.error("addComment failed", error);
    return { error: "Couldn't post the comment. Try again." };
  }
  after(() => notifyReportComment(reportId, me.id, postPreview(body, photos.length)));
  refresh();
  return { error: null };
}

export async function deleteComment(commentId: string): Promise<FormResult> {
  await requireMember();
  if (!isUuid(commentId)) return { error: "That comment doesn't exist." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("trip_report_comments").delete().eq("id", commentId).select("id");
  if (error || !data?.length) return { error: "Couldn't delete the comment." };
  // Its photos went with it; their files go now.
  emptyPhotoTrashLater();
  refresh();
  return { error: null };
}
