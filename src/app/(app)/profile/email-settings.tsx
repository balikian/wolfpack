"use client";

import { startTransition, useActionState, useState } from "react";
import { NEW_EVENTS_CHOICES, type NotificationSettings } from "@/lib/notification-settings";
import { saveEmailSettings, type SettingsState } from "./actions";

const initial: SettingsState = { error: null, saved: false };

/** Which emails this person gets about events. */
export function EmailSettings({ settings }: { settings: NotificationSettings }) {
  const [state, action, pending] = useActionState(saveEmailSettings, initial);
  // Hide "Saved" once something changes again.
  const [dirty, setDirty] = useState(false);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        setDirty(false);
        startTransition(() => action(fd));
      }}
      onChange={() => setDirty(true)}
      className="flex flex-col gap-4"
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">New events</legend>
        {NEW_EVENTS_CHOICES.map((c) => (
          <label key={c.value} className="flex items-start gap-3">
            <input
              type="radio"
              name="new_events"
              value={c.value}
              defaultChecked={settings.new_events === c.value}
              className="mt-1 size-5 shrink-0 accent-[var(--forest)]"
            />
            <span className="flex flex-col">
              <span>{c.label}</span>
              <span className="text-sm text-muted">{c.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-semibold">Events you&apos;re going to</legend>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="event_changes"
            defaultChecked={settings.event_changes}
            className="mt-1 size-5 shrink-0 accent-[var(--forest)]"
          />
          <span className="flex flex-col">
            <span>When the time or place changes, or it&apos;s cancelled</span>
            <span className="text-sm text-muted">
              If you said <b className="font-semibold">I&apos;m in</b> or <b className="font-semibold">Maybe</b>
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            name="reminders"
            defaultChecked={settings.reminders}
            className="mt-1 size-5 shrink-0 accent-[var(--forest)]"
          />
          <span className="flex flex-col">
            <span>A reminder the morning before</span>
            <span className="text-sm text-muted">
              If you said <b className="font-semibold">I&apos;m in</b>
            </span>
          </span>
        </label>
      </fieldset>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 rounded-md bg-forest px-4 font-semibold text-on-forest disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save email choices"}
        </button>
        {state.saved && !dirty && !pending && (
          <span className="text-sm text-muted" role="status">
            Saved
          </span>
        )}
      </div>
      {state.error && (
        <p className="text-sm text-danger" role="alert">
          {state.error}
        </p>
      )}
    </form>
  );
}
