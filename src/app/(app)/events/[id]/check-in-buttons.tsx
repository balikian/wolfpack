"use client";

import { useState, useTransition } from "react";
import { checkIn } from "../attendance-actions";

const CHOICES: { attended: boolean; label: string }[] = [
  { attended: true, label: "I was there" },
  { attended: false, label: "Couldn't make it" },
];

/** Check-in, the same two-way switch look as the RSVP buttons. */
export function CheckInButtons({
  eventId,
  memberId,
  current,
}: {
  eventId: string;
  memberId: string;
  current: boolean | null;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-2">
      <div
        role="group"
        aria-label="Were you there?"
        className="flex overflow-hidden rounded-md border-[1.5px] border-ink bg-card"
      >
        {CHOICES.map((c, i) => {
          const selected = current === c.attended;
          return (
            <button
              key={c.label}
              type="button"
              aria-pressed={selected}
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  setError(null);
                  const result = await checkIn(eventId, memberId, c.attended);
                  if (result.error) setError(result.error);
                })
              }
              className={`min-h-[42px] flex-1 font-semibold disabled:opacity-60 ${
                i > 0 ? "border-l-[1.5px] border-ink" : ""
              } ${selected ? "bg-ink text-paper" : ""}`}
            >
              {c.label}
            </button>
          );
        })}
      </div>
      {error && (
        <p className="text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
