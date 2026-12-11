"use client";

import { useEffect, useEffectEvent, useState, useTransition } from "react";
import type { PhotoView } from "@/lib/photo-types";
import { formatDay, formatTime } from "@/lib/time";
import { deletePhoto } from "@/app/(app)/photos/actions";
import { setEventPoster } from "@/app/(app)/events/actions";
import { BackIcon, CloseIcon, ForwardIcon } from "@/components/icons";

// Photos come from private storage through signed links, so they're plain
// <img> tags: Next's image optimizer would fetch and cache them on its own.
/* eslint-disable @next/next/no-img-element */

/** For an event's maker or an admin: which photo is the poster, to offer "Use as poster". */
type PosterChoice = { eventId: string; currentId: string | null };

/** Square thumbnails; tapping one opens it full screen. */
export function PhotoGrid({
  photos,
  emptyText,
  poster,
}: {
  photos: PhotoView[];
  emptyText: string;
  poster?: PosterChoice;
}) {
  const [open, setOpen] = useState<number | null>(null);

  if (photos.length === 0) return <p className="text-muted">{emptyText}</p>;

  return (
    <>
      <ul className="grid grid-cols-3 gap-1 sm:grid-cols-4">
        {photos.map((p, i) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => setOpen(i)}
              className="block aspect-square w-full overflow-hidden rounded-sm bg-line"
              aria-label={`Open photo ${i + 1} of ${photos.length}`}
            >
              <img src={p.thumbUrl} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
            </button>
          </li>
        ))}
      </ul>
      {open !== null && photos[Math.min(open, photos.length - 1)] && (
        <PhotoViewer
          photos={photos}
          index={Math.min(open, photos.length - 1)}
          onIndex={setOpen}
          onClose={() => setOpen(null)}
          poster={poster}
        />
      )}
    </>
  );
}

export function PhotoViewer({
  photos,
  index,
  onIndex,
  onClose,
  poster,
}: {
  photos: PhotoView[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  poster?: PosterChoice;
}) {
  const photo = photos[index];
  const [deleting, startDeleting] = useTransition();
  const [choosing, startChoosing] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [touchX, setTouchX] = useState<number | null>(null);
  const hasPrev = index > 0;
  const hasNext = index < photos.length - 1;
  const prev = () => hasPrev && onIndex(index - 1);
  const next = () => hasNext && onIndex(index + 1);

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === "Escape") onClose();
    else if (e.key === "ArrowLeft") prev();
    else if (e.key === "ArrowRight") next();
  });

  // Keys work, and the page behind doesn't scroll, while it's open.
  useEffect(() => {
    const listener = (e: KeyboardEvent) => onKey(e);
    window.addEventListener("keydown", listener);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", listener);
      document.body.style.overflow = overflow;
    };
  }, []);

  // Fetch the neighbours ahead, so swiping is quick.
  useEffect(() => {
    for (const p of [photos[index - 1], photos[index + 1]]) if (p) new Image().src = p.fullUrl;
  }, [photos, index]);

  function remove() {
    if (!window.confirm("Delete this photo? This can't be undone.")) return;
    setError(null);
    startDeleting(async () => {
      const result = await deletePhoto(photo.id);
      if (result.error) setError(result.error);
      else if (photos.length === 1) onClose();
      // Otherwise the refreshed list slides the next photo into this spot.
    });
  }

  function makePoster() {
    if (!poster) return;
    setError(null);
    startChoosing(async () => {
      const result = await setEventPoster(poster.eventId, photo.id);
      if (result.error) setError(result.error);
    });
  }

  const when = photo.takenAt ?? photo.addedAt;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Photo ${index + 1} of ${photos.length}`}
      className="fixed inset-0 z-[1200] flex flex-col bg-black text-white"
      onTouchStart={(e) => setTouchX(e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchX === null) return;
        const dx = e.changedTouches[0].clientX - touchX;
        if (dx > 50) prev();
        else if (dx < -50) next();
        setTouchX(null);
      }}
    >
      <div className="flex items-center justify-between gap-2 px-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
        <span className="px-2 text-sm tabular-nums opacity-80">
          {index + 1} / {photos.length}
        </span>
        <button type="button" onClick={onClose} className="grid size-11 place-items-center" aria-label="Close">
          <CloseIcon className="size-6" />
        </button>
      </div>

      <div className="relative flex min-h-0 flex-1 items-center justify-center">
        <img
          key={photo.id}
          src={photo.fullUrl}
          alt=""
          width={photo.width}
          height={photo.height}
          className="max-h-full max-w-full object-contain"
        />
        {hasPrev && (
          <button
            type="button"
            onClick={prev}
            aria-label="Previous photo"
            className="absolute top-1/2 left-1 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-black/50 md:grid"
          >
            <BackIcon className="size-6" />
          </button>
        )}
        {hasNext && (
          <button
            type="button"
            onClick={next}
            aria-label="Next photo"
            className="absolute top-1/2 right-1 hidden size-11 -translate-y-1/2 place-items-center rounded-full bg-black/50 md:grid"
          >
            <ForwardIcon className="size-6" />
          </button>
        )}
      </div>

      <div className="flex items-end justify-between gap-3 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-sm">
        <p className="opacity-80">
          {photo.takenAt ? "Taken" : "Added"} {formatDay(when)}, {formatTime(when)}
          {photo.uploader && (
            <>
              <br />
              by {photo.uploader}
            </>
          )}
        </p>
        <div className="flex flex-col items-end gap-1">
          {poster &&
            (poster.currentId === photo.id ? (
              <span className="text-xs font-semibold opacity-80">The event&apos;s poster</span>
            ) : (
              <button
                type="button"
                onClick={makePoster}
                disabled={choosing}
                className="min-h-9 rounded-md border border-white/40 px-3 font-semibold disabled:opacity-60"
              >
                {choosing ? "Saving…" : "Use as poster"}
              </button>
            ))}
          {photo.canDelete && (
            <button
              type="button"
              onClick={remove}
              disabled={deleting}
              className="min-h-9 rounded-md border border-white/40 px-3 font-semibold disabled:opacity-60"
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          )}
          {error && (
            <p role="alert" className="text-xs text-red-300">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
