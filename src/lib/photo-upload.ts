// Adding one photo from the browser: resize it (photo-prep.ts), upload its
// two files straight to storage into this person's own folder, then add it
// to the album or event. Row-level security checks every step.

import { createClient } from "@/lib/supabase/client";
import { preparePhoto, PhotoPrepError } from "@/lib/photo-prep";
import type { PhotoPlace } from "@/lib/photo-types";

/**
 * A photo's two uploaded files, not yet added anywhere: what
 * post_chat_message() and post_report_comment() take. (Files that never
 * become a photo are cleaned up after a day.)
 */
export type UploadedPhoto = {
  id: string;
  path: string;
  thumb_path: string;
  width: number;
  height: number;
  taken_at: string | null;
};

/** Resizes one photo and uploads its two files into this person's folder. */
export async function uploadPhotoFiles(meId: string, file: File): Promise<UploadedPhoto> {
  const photo = await preparePhoto(file);
  const supabase = createClient();
  const bucket = supabase.storage.from("photos");
  const id = crypto.randomUUID();
  const path = `${meId}/${id}.jpg`;
  const thumbPath = `${meId}/${id}-thumb.jpg`;

  // The files never change, so browsers may keep them for a year.
  const options = { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" };
  const fullUpload = await bucket.upload(path, photo.full, options);
  if (fullUpload.error) throw fullUpload.error;
  const thumbUpload = await bucket.upload(thumbPath, photo.thumb, options);
  if (thumbUpload.error) throw thumbUpload.error;
  return { id, path, thumb_path: thumbPath, width: photo.width, height: photo.height, taken_at: photo.takenAt };
}

/** Uploads and adds one photo; returns its id. */
export async function uploadPhoto(place: PhotoPlace, meId: string, file: File): Promise<string> {
  const files = await uploadPhotoFiles(meId, file);
  const { error } = await createClient()
    .from("photos")
    .insert({
      ...files,
      ...("albumId" in place ? { album_id: place.albumId } : { event_id: place.eventId }),
      uploaded_by: meId,
    });
  if (error) throw error;
  return files.id;
}

/** What to tell the person when a photo couldn't be added. */
export function uploadErrorText(err: unknown): string {
  return err instanceof PhotoPrepError ? err.message : "Couldn't upload it. Try again.";
}
