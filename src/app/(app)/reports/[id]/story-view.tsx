"use client";

import { useState } from "react";
import type { PhotoView } from "@/lib/photo-types";
import { PhotoViewer } from "@/components/photos/photo-grid";

/* eslint-disable @next/next/no-img-element -- private photos through signed links; see photo-grid.tsx */

export type StoryPiece = { text: string } | { photo: PhotoView };

/** The story, with its photos where they were put. Tapping one opens it full screen. */
export function StoryView({ pieces }: { pieces: StoryPiece[] }) {
  const photos = pieces.flatMap((p) => ("photo" in p ? [p.photo] : []));
  const [open, setOpen] = useState<number | null>(null);

  return (
    <section className="flex flex-col gap-4">
      {pieces.map((p, i) =>
        "text" in p ? (
          <p key={i} className="whitespace-pre-wrap break-words">
            {p.text}
          </p>
        ) : (
          <button
            key={i}
            type="button"
            onClick={() => setOpen(photos.indexOf(p.photo))}
            className="block overflow-hidden rounded-md bg-line"
            aria-label="Open photo"
          >
            <img
              src={p.photo.fullUrl}
              alt=""
              width={p.photo.width}
              height={p.photo.height}
              loading="lazy"
              decoding="async"
              className="h-auto max-h-[80vh] w-full object-contain"
            />
          </button>
        ),
      )}
      {open !== null && photos[open] && (
        <PhotoViewer photos={photos} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
      )}
    </section>
  );
}
