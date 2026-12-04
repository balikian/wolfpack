"use client";

import { startTransition, useActionState, useState } from "react";
import Link from "next/link";
import { NAME_MAX } from "@/lib/profile";
import { PACK_NAME_MAX } from "@/lib/names";
import { updateProfile, type ProfileState } from "./actions";

const input = "min-h-11 rounded-md border border-line bg-card px-3 text-base font-normal";
const initial: ProfileState = { error: null, saved: false };

export function ProfileForm({ name, packName, phone }: { name: string; packName: string | null; phone: string | null }) {
  const [state, action, pending] = useActionState(updateProfile, initial);
  // Hide "Saved" once something is typed again.
  const [dirty, setDirty] = useState(false);

  return (
    <form
      // Submitted by hand so a mistake doesn't wipe what was typed.
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setDirty(false);
        startTransition(() => action(fd));
      }}
      onChange={() => setDirty(true)}
      className="flex flex-col gap-3"
    >
      <label className="flex flex-col gap-1 text-sm font-semibold">
        Real name
        <input
          name="display_name"
          required
          maxLength={NAME_MAX}
          defaultValue={name}
          autoComplete="name"
          className={input}
        />
      </label>

      <label className="flex flex-col gap-1 text-sm font-semibold">
        Pack name (optional)
        <input
          name="pack_name"
          maxLength={PACK_NAME_MAX}
          defaultValue={packName ?? ""}
          autoComplete="off"
          placeholder="Air Wolf"
          className={input}
        />
        <span className="font-normal text-muted">
          The pack sees you as &ldquo;{name || "Your Name"} (Pack Name)&rdquo;. No ideas?{" "}
          <Link href="/profile/pack-name" className="font-semibold underline">
            Get one from the name generator
          </Link>
          .
        </span>
      </label>

      <label className="flex flex-col gap-1 text-sm font-semibold">
        Phone (optional)
        <input
          name="phone"
          type="tel"
          inputMode="tel"
          maxLength={25}
          defaultValue={phone ?? ""}
          autoComplete="tel"
          placeholder="206 555 0123"
          className={input}
        />
        <span className="font-normal text-muted">
          Everyone in the pack can see it, so they can call or text you, say on the way to a trailhead.
          For a number outside the US, start with + and the country code.
        </span>
      </label>

      {state.error && (
        <p className="text-sm text-danger" role="alert">
          {state.error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-md bg-blaze px-4 font-semibold text-on-blaze disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        {state.saved && !dirty && !pending && (
          <p className="text-sm text-muted" role="status">
            Saved.
          </p>
        )}
      </div>
    </form>
  );
}
