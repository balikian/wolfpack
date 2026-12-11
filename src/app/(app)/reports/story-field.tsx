"use client";

import { useRef, useState } from "react";
import type { PhotoView } from "@/lib/photo-types";
import { TEXT_MAX, formNumberOnLine, markerOnLine, photoMarker } from "@/lib/trip-reports";
import { CloseIcon, PhotoIcon } from "@/components/icons";

/* eslint-disable @next/next/no-img-element -- previews of local files, and private photos through signed links */

// The story box, with photos placed in it. In the box a photo is a line of
// its own, "[Photo 3]", and the strip under the box shows which photo each
// number is. Saved, the lines become "[photo:<id>]" (or "[photo:new-3]" for
// one still to upload); see "Photos in the story" in trip-reports.ts.

type Slot = { kind: "existing"; photo: PhotoView } | { kind: "new"; file: File; url: string };

export type Story = ReturnType<typeof useStory>;

/**
 * The story's text and photos. `body` is the saved story; `existing` the
 * photos it can use (the event's, or the report's album); `picked` the
 * report's photos, any not placed in the story yet going at the end.
 */
export function useStory(body: string, existing: PhotoView[], picked: string[] = []) {
  const [state, setState] = useState(() => {
    const byId = new Map(existing.map((p) => [p.id, p]));
    const slots = new Map<number, Slot>();
    const numberOf = new Map<string, number>();
    const slotFor = (id: string) => {
      if (!numberOf.has(id)) {
        const n = numberOf.size + 1;
        numberOf.set(id, n);
        slots.set(n, { kind: "existing", photo: byId.get(id)! });
      }
      return `[Photo ${numberOf.get(id)}]`;
    };
    const lines = body.split("\n").flatMap((line) => {
      const id = markerOnLine(line);
      if (!id) return [line];
      return byId.has(id) ? [slotFor(id)] : [];
    });
    for (const id of picked) if (byId.has(id) && !numberOf.has(id)) lines.push(slotFor(id));
    return { text: lines.join("\n"), slots, next: numberOf.size + 1 };
  });

  /** Numbers of the photos in the text now, in order. */
  const inText = [
    ...new Set(state.text.split("\n").flatMap((l) => {
      const n = formNumberOnLine(l);
      return n !== null && state.slots.has(n) ? [n] : [];
    })),
  ];

  return {
    text: state.text,
    slots: state.slots,
    inText,
    setText: (text: string) => setState((s) => ({ ...s, text })),
    /** Adds photos (new files, or existing ones by id) at `pos` in the text. */
    insert(pos: number, add: ({ file: File } | { photo: PhotoView })[]) {
      setState((s) => {
        const slots = new Map(s.slots);
        let next = s.next;
        const markers = add.map((a) => {
          if ("photo" in a) {
            const already = [...slots].find(([, v]) => v.kind === "existing" && v.photo.id === a.photo.id);
            if (already) return `[Photo ${already[0]}]`;
          }
          const n = next++;
          slots.set(n, "photo" in a ? { kind: "existing", photo: a.photo } : { kind: "new", file: a.file, url: URL.createObjectURL(a.file) });
          return `[Photo ${n}]`;
        });
        const before = s.text.slice(0, pos);
        const after = s.text.slice(pos);
        const text =
          before +
          (before === "" || before.endsWith("\n") ? "" : "\n") +
          markers.join("\n") +
          (after.startsWith("\n") ? "" : "\n") +
          after;
        return { text, slots, next };
      });
    },
    /** Takes photo `n` out of the text. */
    remove(n: number) {
      setState((s) => ({
        ...s,
        text: s.text
          .split("\n")
          .filter((l) => formNumberOnLine(l) !== n)
          .join("\n"),
      }));
    },
    /** The story as it's saved. */
    stored(): string {
      return state.text
        .split("\n")
        .flatMap((line) => {
          const n = formNumberOnLine(line);
          if (n === null) return [line];
          const slot = state.slots.get(n);
          if (!slot) return [];
          return [photoMarker(slot.kind === "existing" ? slot.photo.id : `new-${n}`)];
        })
        .join("\n");
    },
    /** New photos in the story, to upload once it's saved: "new-<n>" and the file. */
    toUpload(): { key: string; file: File }[] {
      return inTextNew(state.text, state.slots);
    },
  };
}

function inTextNew(text: string, slots: Map<number, Slot>) {
  const seen = new Set<number>();
  return text.split("\n").flatMap((l) => {
    const n = formNumberOnLine(l);
    const slot = n === null ? undefined : slots.get(n);
    if (n === null || seen.has(n) || slot?.kind !== "new") return [];
    seen.add(n);
    return [{ key: `new-${n}`, file: slot.file }];
  });
}

/** The story box, its photo buttons and the strip of its photos. */
export function StoryField({
  story,
  existing,
  existingLabel,
  canAddNew,
  full,
  disabled,
}: {
  story: Story;
  existing: PhotoView[];
  /** "the event's photos" or "the album". */
  existingLabel: string;
  /** New photos can be added (not when there's nowhere to put them). */
  canAddNew: boolean;
  full: boolean;
  disabled: boolean;
}) {
  const box = useRef<HTMLTextAreaElement>(null);
  const [picking, setPicking] = useState(false);
  // Where the cursor was, so photos go there even after the box loses focus.
  const cursor = useRef<number | null>(null);
  const at = () => cursor.current ?? story.text.length;
  const remember = () => {
    if (box.current) cursor.current = box.current.selectionEnd;
  };

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor="story" className="label">
        The story
      </label>
      <textarea
        id="story"
        ref={box}
        required
        rows={10}
        maxLength={TEXT_MAX.body}
        value={story.text}
        onChange={(e) => {
          story.setText(e.target.value);
          cursor.current = e.target.selectionEnd;
        }}
        onSelect={remember}
        onBlur={remember}
        placeholder="How it went, what you saw, what you'd do differently. Add photos where they belong."
        className="rounded-md border border-line bg-card px-3 py-2 text-base"
      />

      <div className="flex flex-wrap gap-2">
        {canAddNew && !full && (
          <label
            className={`inline-flex min-h-11 items-center gap-2 rounded-md border-[1.5px] border-blaze px-4 font-semibold ${
              disabled ? "opacity-60" : "cursor-pointer"
            }`}
          >
            <PhotoIcon />
            Add photos
            <input
              type="file"
              accept="image/*"
              multiple
              disabled={disabled}
              className="sr-only"
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                if (files.length) story.insert(at(), files.map((file) => ({ file })));
              }}
            />
          </label>
        )}
        {existing.length > 0 && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => setPicking((p) => !p)}
            className="min-h-11 rounded-md border border-line px-4 font-semibold"
          >
            {picking ? "Done picking" : `Pick from ${existingLabel} (${existing.length})`}
          </button>
        )}
      </div>
      {full && (
        <p className="text-sm text-muted">
          The pack&apos;s photo space is full, so no new photos can be added for now. Ask an admin.
        </p>
      )}

      {picking && (
        <div className="flex flex-col gap-2 rounded-md border border-line bg-card p-3">
          <p className="text-sm text-muted">Tap a photo to put it in the story where your cursor was.</p>
          <ul className="grid grid-cols-4 gap-1 sm:grid-cols-5">
            {existing.map((p) => {
              const placed = story.inText.some((n) => {
                const s = story.slots.get(n);
                return s?.kind === "existing" && s.photo.id === p.id;
              });
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    disabled={placed || disabled}
                    onClick={() => story.insert(at(), [{ photo: p }])}
                    className={`relative block aspect-square w-full overflow-hidden rounded-sm bg-line ${placed ? "opacity-40" : ""}`}
                  >
                    <img src={p.thumbUrl} alt="" loading="lazy" className="size-full object-cover" />
                    <span className="sr-only">{placed ? "Already in the story" : "Put in the story"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {story.inText.length > 0 && (
        <ul className="grid grid-cols-4 gap-1 sm:grid-cols-5" aria-label="Photos in the story">
          {story.inText.map((n) => {
            const slot = story.slots.get(n)!;
            const src = slot.kind === "existing" ? slot.photo.thumbUrl : slot.url;
            return (
              <li key={n} className="relative">
                <img src={src} alt="" className="aspect-square w-full rounded-sm bg-line object-cover" />
                <span className="absolute bottom-1 left-1 rounded-sm bg-black/60 px-1.5 text-xs font-semibold text-white">
                  Photo {n}
                </span>
                <button
                  type="button"
                  onClick={() => story.remove(n)}
                  disabled={disabled}
                  aria-label={`Take photo ${n} out of the story`}
                  className="absolute top-1 right-1 grid size-7 place-items-center rounded-full bg-black/60 text-white"
                >
                  <CloseIcon className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
