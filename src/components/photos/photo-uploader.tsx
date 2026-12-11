"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { uploadPhoto, uploadErrorText } from "@/lib/photo-upload";
import type { PhotoPlace } from "@/lib/photo-types";
import { PhotoIcon } from "@/components/icons";

/**
 * "Add photos": each picked photo is resized on the phone and uploaded
 * (see photo-upload.ts). One at a time, so phones don't run out of memory.
 *
 * `place` can be worked out when the first photo is picked (a trip
 * report's album is made then), and `onUploaded` hears which photos were
 * added, to do more with them; it returns an error to show, if any.
 */
export function PhotoUploader({
  place,
  meId,
  full,
  onUploaded,
}: {
  place: PhotoPlace | (() => Promise<PhotoPlace>);
  meId: string;
  full: boolean;
  onUploaded?: (ids: string[]) => Promise<string | null>;
}) {
  const router = useRouter();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const busy = progress !== null;

  // Leaving mid-upload loses the rest; ask first.
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy]);

  async function upload(files: File[]) {
    if (files.length === 0) return;
    setProblems([]);
    setProgress({ done: 0, total: files.length });
    const failed: string[] = [];
    const added: string[] = [];

    let target: PhotoPlace;
    try {
      target = typeof place === "function" ? await place() : place;
    } catch (err) {
      setProblems([err instanceof Error ? err.message : "Couldn't add photos here. Try again."]);
      setProgress(null);
      return;
    }

    for (const [i, file] of files.entries()) {
      try {
        added.push(await uploadPhoto(target, meId, file));
      } catch (err) {
        console.error("photo upload failed", err);
        failed.push(`${file.name}: ${uploadErrorText(err)}`);
      }
      setProgress({ done: i + 1, total: files.length });
    }

    if (onUploaded && added.length > 0) {
      const problem = await onUploaded(added);
      if (problem) failed.push(problem);
    }

    setProblems(failed);
    setProgress(null);
    router.refresh();
  }

  if (full) {
    return (
      <p className="text-sm text-muted">
        The pack&apos;s photo space is full, so no more photos can be added for now. Ask an admin.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <label
        className={`inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-md bg-blaze px-4 font-semibold text-on-blaze ${
          busy ? "opacity-60" : "cursor-pointer"
        }`}
      >
        <PhotoIcon />
        {progress ? `Adding ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…` : "Add photos"}
        <input
          type="file"
          accept="image/*"
          multiple
          disabled={busy}
          className="sr-only"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            void upload(files);
          }}
        />
      </label>
      {busy && <p className="text-xs text-muted">Keep this page open until it&apos;s done.</p>}
      {problems.length > 0 && (
        <ul className="flex flex-col gap-0.5 text-sm text-danger" role="alert">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
