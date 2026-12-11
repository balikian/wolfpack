// Photos sent with a chat message or trip report comment: the browser has
// uploaded their files (photo-upload.ts) and sends what it uploaded. The
// database checks it all again; this turns away anything malformed early.

import { isUuid } from "@/lib/circles";
import { POST_PHOTOS_MAX } from "@/lib/chat-types";
import type { UploadedPhoto } from "@/lib/photo-upload";

/** The photos, or null if any of them isn't a photo this person uploaded. */
export function checkUploadedPhotos(raw: unknown, meId: string): UploadedPhoto[] | null {
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > POST_PHOTOS_MAX) return null;
  const photos: UploadedPhoto[] = [];
  for (const p of raw as Partial<UploadedPhoto>[]) {
    const id = p?.id;
    if (typeof id !== "string" || !isUuid(id)) return null;
    if (p.path !== `${meId}/${id}.jpg` || p.thumb_path !== `${meId}/${id}-thumb.jpg`) return null;
    const { width, height } = p;
    if (!Number.isInteger(width) || !Number.isInteger(height)) return null;
    const takenAt = typeof p.taken_at === "string" && !Number.isNaN(Date.parse(p.taken_at)) ? p.taken_at : null;
    photos.push({ id, path: p.path, thumb_path: p.thumb_path, width: width!, height: height!, taken_at: takenAt });
  }
  return photos;
}
