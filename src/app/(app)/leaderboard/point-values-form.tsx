"use client";

import { useState, useTransition } from "react";
import { POINTS_MAX, type PointValue } from "@/lib/points";
import { savePointValues } from "./actions";

/** Admins: the point values, each in a box, saved together. */
export function PointValuesForm({ values }: { values: PointValue[] }) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        setMessage(null);
        startTransition(async () => {
          const result = await savePointValues({ error: null }, formData);
          setMessage(result.error ? { error: true, text: result.error } : { error: false, text: "Saved." });
        });
      }}
      className="flex flex-col gap-3"
    >
      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line bg-card">
        {values.map((v) => (
          <li key={v.key} className="flex items-center justify-between gap-3 px-3 py-1.5 text-sm">
            <label htmlFor={`pv-${v.key}`}>{v.label}</label>
            <input
              id={`pv-${v.key}`}
              name={`pv:${v.key}`}
              type="number"
              inputMode="numeric"
              step={1}
              min={-POINTS_MAX}
              max={POINTS_MAX}
              required
              defaultValue={v.points}
              className="min-h-9 w-20 rounded-md border border-line bg-card px-2 text-right text-base tabular-nums"
            />
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-md bg-blaze px-4 font-semibold text-on-blaze disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save point values"}
        </button>
        {message && (
          <p role={message.error ? "alert" : "status"} className={`text-sm ${message.error ? "text-danger" : "text-muted"}`}>
            {message.text}
          </p>
        )}
      </div>
    </form>
  );
}
