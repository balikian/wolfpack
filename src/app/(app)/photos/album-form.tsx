"use client";

import { useActionState } from "react";
import { ALBUM_TITLE_MAX } from "@/lib/photo-types";
import type { FormResult } from "./actions";

const input = "min-h-11 rounded-md border border-line bg-card px-3 text-base font-normal";
const labelCls = "flex flex-col gap-1 text-sm font-semibold";

/** New album (name and who can see it), or renaming one (name only). */
export function AlbumForm({
  action,
  initialTitle = "",
  audiences,
  submitLabel,
}: {
  action: (prev: FormResult, formData: FormData) => Promise<FormResult>;
  initialTitle?: string;
  /** Leave out when renaming: who can see an album is fixed. */
  audiences?: { value: string; label: string }[];
  submitLabel: string;
}) {
  const [state, formAction, pending] = useActionState(action, { error: null });

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <label className={labelCls}>
        Name
        <input
          name="title"
          required
          maxLength={ALBUM_TITLE_MAX}
          defaultValue={initialTitle}
          placeholder="Summer 2026"
          className={input}
        />
      </label>
      {audiences && (
        <label className={labelCls}>
          Who can see it
          <select name="audience" defaultValue="everyone" className={input}>
            {audiences.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
          <span className="font-normal text-muted">
            A circle&apos;s albums are seen only by people in that circle. This can&apos;t be changed later.
          </span>
        </label>
      )}
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-11 items-center justify-center self-start rounded-md bg-blaze px-4 font-semibold text-on-blaze disabled:opacity-60"
      >
        {pending ? "Saving…" : submitLabel}
      </button>
    </form>
  );
}
