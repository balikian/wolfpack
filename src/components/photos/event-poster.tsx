"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { PhotoView } from "@/lib/photo-types";
import { uploadErrorText, uploadPhoto } from "@/lib/photo-upload";
import { setEventPoster } from "@/app/(app)/events/actions";
import { PhotoIcon } from "@/components/icons";

/* eslint-disable @next/next/no-img-element -- private photos through signed links; see photo-grid.tsx */

/**
 * An event's poster, shown large under its name, and for the event's maker
 * or an admin, buttons to add, change or remove it. A new poster is uploaded
 * into the event's photos like any other; removing it leaves the photo there.
 */
export function EventPoster({
  eventId,
  meId,
  poster,
  canEdit,
  full,
  hasPhotos,
}: {
  eventId: string;
  meId: string;
  poster: PhotoView | null;
  canEdit: boolean;
  full: boolean;
  /** Whether the event has photos to pick a poster from. */
  hasPhotos: boolean;
}) {
  const router = useRouter();
  const [uploading, setUploading] = useState(false);
  const [removing, startRemoving] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = uploading || removing;

  async function upload(file: File) {
    setError(null);
    setUploading(true);
    try {
      const id = await uploadPhoto({ eventId }, meId, file);
      const result = await setEventPoster(eventId, id);
      if (result.error) setError(result.error);
    } catch (err) {
      console.error("poster upload failed", err);
      setError(uploadErrorText(err));
    } finally {
      setUploading(false);
      router.refresh();
    }
  }

  function remove() {
    setError(null);
    startRemoving(async () => {
      const result = await setEventPoster(eventId, null);
      if (result.error) setError(result.error);
    });
  }

  if (!poster && !canEdit) return null;

  return (
    <section className="flex flex-col gap-2">
      {poster && (
        <img
          src={poster.fullUrl}
          alt="Event poster"
          width={poster.width}
          height={poster.height}
          className="mx-auto block h-auto max-h-[75vh] w-auto max-w-full rounded-lg border border-line"
        />
      )}
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          {!full && (
            <label
              className={`inline-flex min-h-9 items-center gap-1.5 rounded-md border border-line px-3 text-sm font-semibold ${
                busy ? "opacity-60" : "cursor-pointer"
              }`}
            >
              <PhotoIcon className="size-4" />
              {uploading ? "Adding poster…" : poster ? "Change poster" : "Add a poster"}
              <input
                type="file"
                accept="image/*"
                disabled={busy}
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void upload(file);
                }}
              />
            </label>
          )}
          {poster && (
            <button
              type="button"
              onClick={remove}
              disabled={busy}
              className="min-h-9 rounded-md border border-line px-3 text-sm font-semibold disabled:opacity-60"
            >
              {removing ? "Removing…" : "Remove poster"}
            </button>
          )}
          {!poster && hasPhotos && (
            <span className="text-xs text-muted">Or open any of the event&apos;s photos and choose “Use as poster”.</span>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
