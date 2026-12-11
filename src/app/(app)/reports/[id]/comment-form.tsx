"use client";

import { useState, useTransition } from "react";
import { TEXT_MAX } from "@/lib/trip-reports";
import type { UploadedPhoto } from "@/lib/photo-upload";
import { AttachButton, AttachStrip, useAttachments } from "@/components/photos/attach-photos";
import { addComment } from "../actions";

/**
 * Adding a comment, with photos if wanted. What was typed (and picked) stays
 * if it doesn't go through.
 */
export function CommentForm({ reportId, meId }: { reportId: string; meId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [text, setText] = useState("");
  const attachments = useAttachments();
  const canPost = text.trim() !== "" || attachments.count > 0;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!canPost) return;
        setError(null);
        start(async () => {
          let uploaded: UploadedPhoto[] = [];
          const total = attachments.count;
          if (total > 0) {
            setStatus(total === 1 ? "Uploading the photo…" : `Uploading photos: 0 of ${total}…`);
            try {
              uploaded = await attachments.upload(meId, (done) => {
                if (total > 1) setStatus(`Uploading photos: ${done} of ${total}…`);
              });
            } catch (err) {
              setStatus(null);
              setError(err instanceof Error ? err.message : "A photo didn't upload. Try again.");
              return;
            }
          }
          const result = await addComment(reportId, text, uploaded);
          setStatus(null);
          setError(result.error);
          if (!result.error) {
            setText("");
            attachments.clear();
          }
        });
      }}
      className="flex flex-col gap-2"
    >
      <label className="sr-only" htmlFor="comment-body">
        Add a comment
      </label>
      <textarea
        id="comment-body"
        name="body"
        rows={3}
        maxLength={TEXT_MAX.comment}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          if (!pending) attachments.paste(e);
        }}
        placeholder="Were you there too? Add your side of it."
        className="rounded-md border border-line bg-card px-3 py-2 text-base"
      />
      <AttachStrip attachments={attachments} disabled={pending} />
      {status && (
        <p role="status" className="text-sm text-muted">
          {status}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex items-center gap-2">
        <AttachButton attachments={attachments} disabled={pending} />
        <button
          type="submit"
          disabled={pending || !canPost}
          className="min-h-11 rounded-md bg-blaze px-4 font-semibold text-on-blaze disabled:opacity-60"
        >
          {pending ? "Posting…" : "Comment"}
        </button>
      </div>
    </form>
  );
}
