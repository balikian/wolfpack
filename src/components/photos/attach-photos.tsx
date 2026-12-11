"use client";

// Photos attached to a chat message or a trip report comment before it's
// sent: picked, previewed, then uploaded just before posting. The message
// and its photos are added together (post_chat_message / post_report_comment).

import { useEffect, useRef, useState } from "react";
import { POST_PHOTOS_MAX } from "@/lib/chat-types";
import { uploadPhotoFiles, type UploadedPhoto } from "@/lib/photo-upload";
import { PhotoPrepError } from "@/lib/photo-prep";
import { CloseIcon, PhotoIcon } from "@/components/icons";

/* eslint-disable @next/next/no-img-element */

type Attachment = { key: number; file: File; url: string };

/** The picked photos, with previews, and uploading them. */
export function useAttachments() {
  const [items, setItems] = useState<Attachment[]>([]);
  const [note, setNote] = useState<string | null>(null);
  const nextKey = useRef(0);
  const urls = useRef(new Set<string>());

  // Previews are object URLs; let them go when the form goes away.
  useEffect(() => {
    const held = urls.current;
    return () => {
      for (const url of held) URL.revokeObjectURL(url);
    };
  }, []);

  function add(files: File[]) {
    setNote(null);
    const room = POST_PHOTOS_MAX - items.length;
    if (files.length > room) setNote(`Up to ${POST_PHOTOS_MAX} photos at a time.`);
    const added = files.slice(0, Math.max(0, room)).map((file) => {
      const url = URL.createObjectURL(file);
      urls.current.add(url);
      return { key: nextKey.current++, file, url };
    });
    setItems((current) => [...current, ...added]);
  }

  function remove(key: number) {
    setNote(null);
    setItems((current) => {
      const gone = current.find((a) => a.key === key);
      if (gone) {
        URL.revokeObjectURL(gone.url);
        urls.current.delete(gone.url);
      }
      return current.filter((a) => a.key !== key);
    });
  }

  /**
   * For the text box's onPaste: a pasted image (a screenshot, or one copied
   * from a web page or a photos app) is attached instead of typed in. Text
   * copied from a document can carry a picture of itself too, so anything
   * with plain text in it pastes as text, as usual.
   */
  function paste(e: React.ClipboardEvent) {
    const images = [...e.clipboardData.files].filter((file) => file.type.startsWith("image/"));
    if (images.length === 0 || e.clipboardData.getData("text/plain").trim()) return;
    e.preventDefault();
    add(images);
  }

  function clear() {
    for (const a of items) {
      URL.revokeObjectURL(a.url);
      urls.current.delete(a.url);
    }
    setItems([]);
    setNote(null);
  }

  /**
   * Uploads every photo's files, one at a time (phones have little memory
   * for resizing). Throws a message to show if one fails.
   */
  async function upload(meId: string, onProgress?: (done: number) => void): Promise<UploadedPhoto[]> {
    const done: UploadedPhoto[] = [];
    for (const a of items) {
      try {
        done.push(await uploadPhotoFiles(meId, a.file));
      } catch (err) {
        throw new Error(
          err instanceof PhotoPrepError ? err.message : "A photo didn't upload. Check your connection and try again.",
        );
      }
      onProgress?.(done.length);
    }
    return done;
  }

  return { items, count: items.length, full: items.length >= POST_PHOTOS_MAX, note, add, paste, remove, clear, upload };
}

export type Attachments = ReturnType<typeof useAttachments>;

/** The square button that picks photos. */
export function AttachButton({ attachments, disabled }: { attachments: Attachments; disabled?: boolean }) {
  const off = disabled || attachments.full;
  return (
    <label
      title="Add photos"
      className={`grid size-11 shrink-0 place-items-center rounded-md border border-line bg-card text-muted ${
        off ? "opacity-50" : "cursor-pointer hover:text-ink"
      }`}
    >
      <PhotoIcon />
      <span className="sr-only">Add photos</span>
      <input
        type="file"
        accept="image/*"
        multiple
        disabled={off}
        className="sr-only"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) attachments.add(files);
        }}
      />
    </label>
  );
}

/** Previews of the picked photos, each with a ✕ to take it off. */
export function AttachStrip({ attachments, disabled }: { attachments: Attachments; disabled?: boolean }) {
  if (attachments.count === 0 && !attachments.note) return null;
  return (
    <div className="flex flex-col gap-1">
      {attachments.count > 0 && (
        <ul className="flex flex-wrap gap-2">
          {attachments.items.map((a) => (
            <li key={a.key} className="relative size-16 overflow-hidden rounded-md bg-line">
              <img src={a.url} alt="" className="size-full object-cover" />
              <button
                type="button"
                disabled={disabled}
                onClick={() => attachments.remove(a.key)}
                aria-label="Take this photo off"
                className="absolute top-0.5 right-0.5 grid size-6 place-items-center rounded-full bg-black/60 text-white"
              >
                <CloseIcon className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {attachments.note && <p className="text-xs text-muted">{attachments.note}</p>}
    </div>
  );
}
