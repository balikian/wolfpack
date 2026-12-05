"use client";

import { useState, useTransition } from "react";
import { CAR_MAX_SEATS, CAR_NOTE_MAX, CAR_PLACE_MAX } from "@/lib/event-extras";
import type { ExtrasResult } from "../extras-actions";

type Values = { seats: number; leavingFrom: string; leavingAt: string; note: string };

/**
 * "Offer my car", or a driver's "Edit": a button that opens the car's
 * details. Typed values survive an error (the form isn't reset).
 */
export function CarForm({
  action,
  initial,
  openLabel,
  saveLabel,
}: {
  action: (prev: ExtrasResult, formData: FormData) => Promise<ExtrasResult>;
  initial?: Values;
  openLabel: string;
  saveLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const values = initial ?? { seats: 3, leavingFrom: "", leavingAt: "", note: "" };
  const field = "min-h-11 rounded-md border border-line bg-card px-3 text-base";

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-9 self-start rounded-md border border-line px-3 text-sm font-semibold"
      >
        {openLabel}
      </button>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        setError(null);
        startTransition(async () => {
          const result = await action({ error: null }, formData);
          if (result.error) setError(result.error);
          else setOpen(false);
        });
      }}
      className="flex flex-col gap-3 rounded-md border border-line bg-card p-3"
    >
      <label className="flex items-center gap-3">
        <span className="font-semibold">Seats for others</span>
        <select name="seats" defaultValue={values.seats} className={field}>
          {Array.from({ length: CAR_MAX_SEATS }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">
          Leaving from <span className="font-normal text-muted">(optional)</span>
        </span>
        <input
          name="leaving_from"
          defaultValue={values.leavingFrom}
          maxLength={CAR_PLACE_MAX}
          placeholder="Eastgate park and ride"
          className={field}
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">
          Leaving at <span className="font-normal text-muted">(optional)</span>
        </span>
        <input type="datetime-local" name="leaving_at" defaultValue={values.leavingAt} className={field} />
      </label>
      <label className="flex flex-col gap-1">
        <span className="font-semibold">
          Note <span className="font-normal text-muted">(optional)</span>
        </span>
        <textarea
          name="note"
          defaultValue={values.note}
          maxLength={CAR_NOTE_MAX}
          rows={2}
          placeholder="Room for one cooler. Back by 6."
          className={`${field} py-2`}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-md bg-blaze px-4 font-semibold text-on-blaze disabled:opacity-60"
        >
          {pending ? "Saving…" : saveLabel}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          disabled={pending}
          className="min-h-11 rounded-md border border-line px-4 font-semibold"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
