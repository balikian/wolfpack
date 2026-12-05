"use client";

import { useState, useTransition } from "react";
import { BRING_ITEM_MAX } from "@/lib/event-extras";
import type { ExtrasResult } from "../extras-actions";

/** Adds something to the bring list, optionally as yours to bring. */
export function AddItemForm({
  action,
}: {
  action: (prev: ExtrasResult, formData: FormData) => Promise<ExtrasResult>;
}) {
  const [name, setName] = useState("");
  const [mine, setMine] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        setError(null);
        startTransition(async () => {
          const result = await action({ error: null }, formData);
          if (result.error) {
            setError(result.error);
          } else {
            setName("");
            setMine(false);
          }
        });
      }}
      className="flex flex-col gap-2"
    >
      <div className="flex gap-2">
        <label htmlFor="bring-name" className="sr-only">
          Something to bring
        </label>
        <input
          id="bring-name"
          name="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={BRING_ITEM_MAX}
          placeholder="Ice, 2 bags"
          className="min-h-11 min-w-0 flex-1 rounded-md border border-line bg-card px-3 text-base"
        />
        <button
          type="submit"
          disabled={pending || !name.trim()}
          className="min-h-11 rounded-md border border-line px-4 font-semibold disabled:opacity-60"
        >
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name="mine"
          checked={mine}
          onChange={(e) => setMine(e.target.checked)}
          className="size-4 accent-blaze"
        />
        I&apos;m bringing it
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
