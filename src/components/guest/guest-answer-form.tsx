"use client";

import { useState, useTransition } from "react";
import { GUEST_EXTRA_MAX, GUEST_NAME_MAX } from "@/lib/guests";

type Status = "going" | "maybe" | "no";
export type GuestFormResult = { error: string | null; notice?: string };

const CHOICES: { status: Status; label: string }[] = [
  { status: "going", label: "I'm in" },
  { status: "maybe", label: "Maybe" },
  { status: "no", label: "Can't" },
];

/**
 * A guest's answer: I'm in / Maybe / Can't, and how many people they're
 * bringing. With `askWho`, it also asks for their name and email (the share
 * page); otherwise it changes the answer of the guest whose page this is.
 */
export function GuestAnswerForm({
  action,
  askWho,
  current,
  currentExtra = 0,
  submitLabel,
}: {
  action: (prev: GuestFormResult, formData: FormData) => Promise<GuestFormResult>;
  askWho: boolean;
  current: Status | null;
  currentExtra?: number;
  submitLabel: string;
}) {
  const [status, setStatus] = useState<Status | null>(current);
  const [result, setResult] = useState<GuestFormResult | null>(null);
  const [pending, startTransition] = useTransition();
  const field = "min-h-11 w-full rounded-md border border-line bg-card px-3 text-base";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        setResult(null);
        startTransition(async () => setResult(await action({ error: null }, formData)));
      }}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="status" value={status ?? ""} />
      <div role="group" aria-label="Your answer" className="flex overflow-hidden rounded-md border-[1.5px] border-ink bg-card">
        {CHOICES.map((c, i) => (
          <button
            key={c.status}
            type="button"
            aria-pressed={status === c.status}
            onClick={() => setStatus(c.status)}
            className={`min-h-[42px] flex-1 font-semibold ${i > 0 ? "border-l-[1.5px] border-ink" : ""} ${
              status === c.status ? "bg-ink text-paper" : ""
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {status && status !== "no" && (
        <label className="flex items-center justify-between gap-3">
          <span>People you&apos;re bringing</span>
          <select name="extra" defaultValue={currentExtra} className="min-h-11 rounded-md border border-line bg-card px-3 text-base">
            {Array.from({ length: GUEST_EXTRA_MAX + 1 }, (_, n) => (
              <option key={n} value={n}>
                {n === 0 ? "Just me" : `+${n}`}
              </option>
            ))}
          </select>
        </label>
      )}

      {askWho && (
        <>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-semibold">Your name</span>
            <input name="name" required maxLength={GUEST_NAME_MAX} autoComplete="name" className={field} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-sm font-semibold">Your email</span>
            <input name="email" type="email" required maxLength={254} autoComplete="email" className={field} />
            <span className="text-xs text-muted">We&apos;ll email you a link to change your answer later.</span>
          </label>
          {/* A trap for bots: people never see or fill this in. */}
          <div aria-hidden className="absolute -left-[9999px] h-px w-px overflow-hidden">
            <label>
              Website
              <input name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>
        </>
      )}

      <button
        type="submit"
        disabled={pending || !status}
        className="min-h-11 rounded-md bg-blaze px-4 font-semibold text-on-blaze disabled:opacity-60"
      >
        {pending ? "Saving…" : submitLabel}
      </button>
      {result?.error && (
        <p role="alert" className="text-sm text-danger">
          {result.error}
        </p>
      )}
      {result?.notice && (
        <p role="status" className="text-sm">
          {result.notice}
        </p>
      )}
    </form>
  );
}
