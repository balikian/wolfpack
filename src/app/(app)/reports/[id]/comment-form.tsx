"use client";

import { useState, useTransition } from "react";
import { TEXT_MAX } from "@/lib/trip-reports";
import { addComment } from "../actions";

/** Adding a comment. What was typed stays if it doesn't go through. */
export function CommentForm({ reportId }: { reportId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const data = new FormData(form);
        start(async () => {
          const result = await addComment(reportId, { error: null }, data);
          setError(result.error);
          if (!result.error) form.reset();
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
        required
        rows={3}
        maxLength={TEXT_MAX.comment}
        placeholder="Were you there too? Add your side of it."
        className="rounded-md border border-line bg-card px-3 py-2 text-base"
      />
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 self-start rounded-md bg-blaze px-4 font-semibold text-on-blaze disabled:opacity-60"
      >
        {pending ? "Posting…" : "Comment"}
      </button>
    </form>
  );
}
