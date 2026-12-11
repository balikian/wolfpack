"use client";

// The photos in a chat message or a trip report comment: small thumbnails
// that open full screen.

import { useState } from "react";
import type { PhotoView } from "@/lib/photo-types";
import { PhotoViewer } from "@/components/photos/photo-grid";

/* eslint-disable @next/next/no-img-element */

export function PostPhotos({
  photos,
  expected,
  alignEnd = false,
}: {
  photos: PhotoView[] | undefined;
  /** How many the message says it has, for placeholders while they load. */
  expected: number;
  alignEnd?: boolean;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const one = expected === 1;
  const box = one ? "h-48 max-w-64" : "size-24";

  // Still loading: grey boxes the right size.
  if (!photos) {
    return (
      <ul className={`flex flex-wrap gap-1 ${alignEnd ? "justify-end" : ""}`} aria-busy>
        {Array.from({ length: expected }, (_, i) => (
          <li key={i} className={`${one ? "h-48 w-48" : "size-24"} animate-pulse rounded-md bg-line`} />
        ))}
      </ul>
    );
  }
  if (photos.length === 0) return <p className="text-sm italic text-muted">Photo removed</p>;

  return (
    <>
      <ul className={`flex flex-wrap gap-1 ${alignEnd ? "justify-end" : ""}`}>
        {photos.map((p, i) => (
          <li key={p.id}>
            <button
              type="button"
              onClick={() => setOpen(i)}
              className={`block overflow-hidden rounded-md bg-line ${box}`}
              aria-label={`Open photo ${i + 1} of ${photos.length}`}
            >
              <img
                src={p.thumbUrl}
                alt=""
                loading="lazy"
                decoding="async"
                width={p.width}
                height={p.height}
                className={one ? "h-full w-auto max-w-full object-cover" : "size-full object-cover"}
              />
            </button>
          </li>
        ))}
      </ul>
      {open !== null && photos[open] && (
        <PhotoViewer photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </>
  );
}
