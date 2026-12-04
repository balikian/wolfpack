// Photo types shared by the server and the browser.

/** Where photos live: a standalone album or an event's own album. */
export type PhotoPlace = { albumId: string } | { eventId: string };

/** A photo ready to show, with signed links that work for a few hours. */
export type PhotoView = {
  id: string;
  fullUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  takenAt: string | null;
  addedAt: string;
  uploader: string | null;
  canDelete: boolean;
};

export const ALBUM_TITLE_MAX = 80;

/** "120 MB" or "1.2 GB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}
