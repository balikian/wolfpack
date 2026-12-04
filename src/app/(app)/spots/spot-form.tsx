"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PlaceField } from "@/components/place-field";
import { useOnline } from "@/components/use-online";
import { MONTHS, SPOT_KINDS, SPOT_NAME_MAX, SPOT_NOTES_MAX, parseSpotForm } from "@/lib/spots";
import { queueSpot, randomKey, withTimeout } from "@/lib/offline-spots";
import type { FormResult } from "./actions";
import { QueuedSpots } from "./queued-spots";

export type SpotFormValues = {
  name: string;
  kind: string;
  audience: string; // "everyone" or a circle id
  notes: string;
  lat: number | null;
  lng: number | null;
  months: number[];
};

type Option = { value: string; label: string };

const input = "min-h-11 rounded-md border border-line bg-card px-3 text-base font-normal";
const labelCls = "flex flex-col gap-1 text-sm font-semibold";
const heading = "label";

const kindOptions = Object.entries(SPOT_KINDS).map(([value, k]) => ({ value, label: `${k.emoji} ${k.label}` }));

type FormProps = {
  action: (prev: FormResult, formData: FormData) => Promise<FormResult>;
  initial: SpotFormValues;
  audiences: Option[];
  submitLabel: string;
  /** New spots only: without signal, save on the phone to upload later. */
  offline?: { memberId: string };
};

// How long to wait for the server before keeping the spot on the phone
// instead. If the upload went through after all, its key stops a second copy.
const SERVER_WAIT_MS = 20_000;

export function SpotForm(props: FormProps) {
  // A fresh form (and offline key) after each spot saved on the phone.
  const [round, setRound] = useState(0);
  return <SpotFormInner key={round} {...props} onAnother={() => setRound((r) => r + 1)} />;
}

function SpotFormInner({
  action,
  initial,
  audiences,
  submitLabel,
  offline,
  onAnother,
}: FormProps & { onAnother: () => void }) {
  const router = useRouter();
  const online = useOnline();
  // One key per spot, kept across retries of the same spot.
  const clientKey = useRef<string | null>(null);

  async function saveOnPhone(data: FormData): Promise<FormResult> {
    const parsed = parseSpotForm(data);
    if (!parsed.ok || !offline) return { error: parsed.ok ? "Couldn't save the spot. Try again." : parsed.error };
    const audience = String(data.get("audience"));
    try {
      await queueSpot({
        key: String(data.get("client_key")),
        memberId: offline.memberId,
        name: parsed.fields.name,
        kind: parsed.fields.kind,
        audience,
        audienceLabel: audiences.find((a) => a.value === audience)?.label ?? "",
        notes: parsed.fields.notes ?? "",
        lat: parsed.fields.lat,
        lng: parsed.fields.lng,
        months: parsed.fields.good_months,
        savedAt: new Date().toISOString(),
      });
    } catch {
      return { error: "Couldn't reach the server or save the spot on this phone. Try again when you have signal." };
    }
    return { error: null, queued: true };
  }

  const [state, formAction, pending] = useActionState(
    offline
      ? async (prev: FormResult, data: FormData): Promise<FormResult> => {
          if (!navigator.onLine) return saveOnPhone(data);
          try {
            return await withTimeout(action(prev, data), SERVER_WAIT_MS);
          } catch {
            // No answer from the server: keep it on the phone for later.
            return saveOnPhone(data);
          }
        }
      : action,
    { error: null },
  );

  useEffect(() => {
    if (state.id) router.push(`/spots/${state.id}`);
  }, [state.id, router]);

  if (state.queued) {
    return (
      <section className="flex flex-col gap-4">
        <div role="status" className="flex flex-col gap-2 rounded-md border border-line bg-card p-4">
          <p className="font-semibold">Saved on this phone.</p>
          <p className="text-sm">
            It uploads by itself the next time Wolfpack is open with signal. Until then, only this
            phone has it.
          </p>
          <button
            type="button"
            onClick={onAnother}
            className="min-h-11 self-start rounded-md bg-blaze px-4 font-semibold text-on-blaze"
          >
            Add another spot
          </button>
        </div>
        <QueuedSpots />
      </section>
    );
  }

  return (
    <form
      // Submitted by hand so an error doesn't wipe what was typed.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        if (
          data.get("audience") === "everyone" &&
          initial.audience !== "everyone" &&
          !window.confirm("Share this spot with everyone in the pack? They'll all see exactly where it is.")
        ) {
          return;
        }
        if (offline) data.set("client_key", (clientKey.current ??= randomKey()));
        startTransition(() => formAction(data));
      }}
      className="flex flex-col gap-6"
    >
      {offline && !online && (
        <p role="status" className="rounded-md border border-blaze bg-card p-3 text-sm">
          No signal right now. You can still save: the spot stays on this phone and uploads when
          you&apos;re back in range. Search won&apos;t work, but &quot;I&apos;m here now&quot; will.
        </p>
      )}
      <section className="flex flex-col gap-3">
        <div className="flex gap-2">
          <label className={`${labelCls} w-40`}>
            Kind
            <select name="kind" defaultValue={initial.kind} className={input}>
              {kindOptions.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className={`${labelCls} min-w-0 flex-1`}>
            Name
            <input
              name="name"
              required
              maxLength={SPOT_NAME_MAX}
              defaultValue={initial.name}
              autoComplete="off"
              placeholder="Chanterelle hillside"
              className={input}
            />
          </label>
        </div>

        <label className={labelCls}>
          Who can see it
          <select name="audience" defaultValue={initial.audience} className={input}>
            {audiences.map((a) => (
              <option key={a.value} value={a.value}>
                {a.label}
              </option>
            ))}
          </select>
          <span className="font-normal text-muted">
            Only people who can see a spot get its location. Nobody else can tell it exists.
          </span>
        </label>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className={heading}>Where</h2>
        <p className="text-sm text-muted">
          To get close, search for a nearby lake, trail or town (searches go to a public map
          service, so don&apos;t type anything secret there). Then zoom in and tap the map on the
          exact spot, or use &quot;I&apos;m here now&quot; when you&apos;re standing on it. The
          layers button in the map corner switches to topo or satellite.
        </p>
        <PlaceField
          // The search box isn't saved; only the pin is.
          nameField="map_search"
          latName="lat"
          lngName="lng"
          label="Move the map to (optional)"
          placeholder="e.g. Rattlesnake Lake"
          mapLabel="Map for the spot. Tap to drop a pin."
          initialName=""
          initialPin={initial.lat !== null && initial.lng !== null ? { lat: initial.lat, lng: initial.lng } : null}
          saved={[]}
          savedHeading=""
          pinOnPick={false}
        />
      </section>

      <fieldset className="flex flex-col gap-2">
        <legend className={`${heading} mb-2 w-full`}>When it&apos;s good</legend>
        <div className="grid grid-cols-12 gap-[3px]">
          {MONTHS.map((m) => (
            <label key={m.n} className="relative">
              <input
                type="checkbox"
                name="month"
                value={m.n}
                defaultChecked={initial.months.includes(m.n)}
                aria-label={m.name}
                className="peer absolute inset-0 size-full cursor-pointer opacity-0"
              />
              <span
                aria-hidden
                className="block rounded-[3px] bg-soft py-2 text-center text-xs font-bold text-muted peer-checked:bg-gold peer-checked:text-on-c peer-focus-visible:outline-2 peer-focus-visible:outline-blaze"
              >
                {m.short}
              </span>
            </label>
          ))}
        </div>
        <p className="text-sm text-muted">Tap the months it&apos;s worth going. Leave them all off if you&apos;re not sure.</p>
      </fieldset>

      <label className={labelCls}>
        Notes
        <textarea
          name="notes"
          rows={4}
          maxLength={SPOT_NOTES_MAX}
          defaultValue={initial.notes}
          placeholder="How to find it, the best time of year, where to park…"
          className={`${input} py-2`}
        />
      </label>

      {state.error && (
        <p className="text-sm text-danger" role="alert">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="min-h-11 self-start rounded-md bg-blaze px-6 font-semibold text-on-blaze disabled:opacity-60"
      >
        {pending ? "Saving…" : offline && !online ? "Save on this phone" : submitLabel}
      </button>
    </form>
  );
}
