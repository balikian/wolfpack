import "server-only";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fullName } from "@/lib/names";
import type { PhotoPlace, PhotoView } from "@/lib/photo-types";

/** How long a signed photo link works. Long enough to leave a page open. */
const LINK_SECONDS = 6 * 60 * 60;

type PhotoRow = {
  id: string;
  uploaded_by: string | null;
  path: string;
  thumb_path: string;
  width: number;
  height: number;
  taken_at: string | null;
  created_at: string;
};

/**
 * Signed links for files, by path. Signing runs as the signed-in person, so
 * the bucket's own rules refuse any file they can't see.
 */
export async function signPhotoPaths(paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from("photos").createSignedUrls(paths, LINK_SECONDS);
  if (error) console.error("signing photo links failed", error);
  return new Map(
    (data ?? []).flatMap((d) => (d.path && d.signedUrl && !d.error ? [[d.path, d.signedUrl] as const] : [])),
  );
}

/**
 * The photos in an album or event, in the order they were taken (or added),
 * with links to show them. Row-level security returns nothing for a place
 * this person can't see.
 */
export async function loadPhotos(place: PhotoPlace, me: { id: string; role: string }): Promise<PhotoView[]> {
  const supabase = await createClient();
  let query = supabase.from("photos").select("id, uploaded_by, path, thumb_path, width, height, taken_at, created_at");
  query = "albumId" in place ? query.eq("album_id", place.albumId) : query.eq("event_id", place.eventId);
  const { data: rows } = await query.returns<PhotoRow[]>();
  if (!rows?.length) return [];

  const uploaderIds = [...new Set(rows.map((r) => r.uploaded_by).filter((id): id is string => !!id))];
  const [links, { data: people }] = await Promise.all([
    signPhotoPaths(rows.flatMap((r) => [r.path, r.thumb_path])),
    supabase
      .from("members")
      .select("id, display_name, pack_name")
      .in("id", uploaderIds)
      .returns<{ id: string; display_name: string; pack_name: string | null }[]>(),
  ]);
  const nameOf = new Map((people ?? []).map((p) => [p.id, fullName(p)]));
  const when = (r: PhotoRow) => Date.parse(r.taken_at ?? r.created_at);

  return rows
    .sort((a, b) => when(a) - when(b) || a.created_at.localeCompare(b.created_at))
    .flatMap((r) => {
      const full = links.get(r.path);
      const thumb = links.get(r.thumb_path);
      if (!full || !thumb) return [];
      return [
        {
          id: r.id,
          fullUrl: full,
          thumbUrl: thumb,
          width: r.width,
          height: r.height,
          takenAt: r.taken_at,
          addedAt: r.created_at,
          uploader: r.uploaded_by ? (nameOf.get(r.uploaded_by) ?? null) : null,
          canDelete: r.uploaded_by === me.id || me.role === "admin",
        },
      ];
    });
}

/**
 * The photos in some trip report comments, by comment, in the order they
 * were added. Deleting a comment deletes its photos, so they aren't
 * deleted one by one.
 */
export async function loadCommentPhotos(commentIds: string[]): Promise<Map<string, PhotoView[]>> {
  const byComment = new Map<string, PhotoView[]>();
  if (commentIds.length === 0) return byComment;
  const supabase = await createClient();
  const { data: rows } = await supabase
    .from("photos")
    .select("id, comment_id, uploaded_by, path, thumb_path, width, height, taken_at, created_at")
    .in("comment_id", commentIds)
    .order("created_at")
    .returns<(PhotoRow & { comment_id: string })[]>();
  const links = await signPhotoPaths((rows ?? []).flatMap((r) => [r.path, r.thumb_path]));
  for (const r of rows ?? []) {
    const fullUrl = links.get(r.path);
    const thumbUrl = links.get(r.thumb_path);
    if (!fullUrl || !thumbUrl) continue;
    const list = byComment.get(r.comment_id) ?? [];
    list.push({
      id: r.id,
      fullUrl,
      thumbUrl,
      width: r.width,
      height: r.height,
      takenAt: r.taken_at,
      addedAt: r.created_at,
      uploader: null,
      canDelete: false,
    });
    byComment.set(r.comment_id, list);
  }
  return byComment;
}

/** Bytes used in the photos bucket and the most it may hold. */
export async function loadPhotoSpace(): Promise<{ used: number; limit: number }> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("photo_space_used");
  return { used: Number(data ?? 0), limit: PHOTO_SPACE_LIMIT };
}

/** Matches public.photo_space_limit() in the photos migration. */
export const PHOTO_SPACE_LIMIT = 900 * 1024 * 1024;

/**
 * After a delete that may have taken photos with it (a photo, album, event
 * or circle): empty the trash once the response has gone. If it fails, the
 * daily job tries again.
 */
export function emptyPhotoTrashLater() {
  after(async () => {
    try {
      await emptyPhotoTrash();
    } catch (err) {
      console.error("emptying photo trash failed", err);
    }
  });
}

/**
 * Deletes files that no photo needs any more: those of deleted photos, and
 * uploads over a day old that never became a photo. Runs with the secret
 * key (people can't delete files themselves), after a delete and daily.
 */
export async function emptyPhotoTrash(): Promise<{ deleted: number }> {
  const admin = createAdminClient();
  const { data, error } = await admin.rpc("photo_files_to_delete");
  if (error) throw error;
  const names = (data ?? []) as string[];

  let deleted = 0;
  for (let i = 0; i < names.length; i += 100) {
    const batch = names.slice(i, i + 100);
    const { error: removeError } = await admin.storage.from("photos").remove(batch);
    if (removeError) throw removeError;
    const { error: trashError } = await admin.from("storage_trash").delete().in("name", batch);
    if (trashError) throw trashError;
    deleted += batch.length;
  }
  return { deleted };
}
