"use client";

import { useState, useTransition } from "react";
import type { AttendanceResult } from "../attendance-actions";

/** Pick a person and add them: a chef, a sous chef or a host. */
export function CrewPicker({
  action,
  choices,
  label,
  buttonLabel,
}: {
  action: (prev: AttendanceResult, formData: FormData) => Promise<AttendanceResult>;
  choices: { id: string; name: string }[];
  /** For screen readers: "Chef for night 1". */
  label: string;
  buttonLabel: string;
}) {
  const [member, setMember] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (choices.length === 0) return null;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        setError(null);
        startTransition(async () => {
          const result = await action({ error: null }, formData);
          if (result.error) setError(result.error);
          else setMember("");
        });
      }}
      className="flex flex-col gap-1"
    >
      <div className="flex gap-2">
        <select
          name="member"
          aria-label={label}
          value={member}
          onChange={(e) => setMember(e.target.value)}
          className="min-h-9 min-w-0 flex-1 rounded-md border border-line bg-card px-2 text-sm"
        >
          <option value="">Pick someone…</option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={pending || !member}
          className="min-h-9 rounded-md border border-line px-3 text-sm font-semibold disabled:opacity-60"
        >
          {pending ? "Saving…" : buttonLabel}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
