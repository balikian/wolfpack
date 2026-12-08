"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { setRsvp } from "../actions";

type Status = "going" | "maybe" | "no";

const CHOICES: { status: Status; label: string }[] = [
  { status: "going", label: "I'm in" },
  { status: "maybe", label: "Maybe" },
  { status: "no", label: "Can't" },
];

/** A three-way switch: I'm in, Maybe, Can't. */
export function RsvpButtons({ eventId, current }: { eventId: string; current: Status | null }) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-2">
      <div
        role="group"
        aria-label="Your answer"
        className="flex overflow-hidden rounded-md border-[1.5px] border-ink bg-card"
      >
        {CHOICES.map((c, i) => {
          const selected = current === c.status;
          return (
            <button
              key={c.status}
              type="button"
              aria-pressed={selected}
              disabled={pending}
              onClick={() =>
                startTransition(async () => {
                  setError(null);
                  try {
                    const result = await setRsvp(eventId, c.status);
                    if (result.error) setError(result.error);
                  } catch (e) {
                    // A sign-in redirect isn't a failure; let Next follow it.
                    unstable_rethrow(e);
                    // Usually the connection dropped: say so here instead
                    // of replacing the whole page.
                    setError(
                      navigator.onLine
                        ? "Couldn't save your answer. Check your connection and try again."
                        : "No signal. Try again once you're back online.",
                    );
                  }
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
