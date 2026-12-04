// Adding one photo from the browser: resize it (photo-prep.ts), upload its
// two files straight to storage into this person's own folder, then add it
// to the album or event. Row-level security checks every step.

import { createClient } from "@/lib/supabase/client";
import { preparePhoto, PhotoPrepError } from "@/lib/photo-prep";
import type { PhotoPlace } from "@/lib/photo-types";

/** Uploads and adds one photo; returns its id. */
export async function uploadPhoto(place: PhotoPlace, meId: string, file: File): Promise<string> {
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

  const { error } = await supabase.from("photos").insert({
    id,
    ...("albumId" in place ? { album_id: place.albumId } : { event_id: place.eventId }),
    uploaded_by: meId,
    path,
    thumb_path: thumbPath,
    width: photo.width,
    height: photo.height,
    taken_at: photo.takenAt,
  });
  if (error) throw error;
  return id;
}

/** What to tell the person when a photo couldn't be added. */
export function uploadErrorText(err: unknown): string {
  return err instanceof PhotoPrepError ? err.message : "Couldn't upload it. Try again.";
}
