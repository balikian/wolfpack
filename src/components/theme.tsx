"use client";

import { useSyncExternalStore } from "react";
import { LOOKS, LOOK_KEY as KEY, type Look } from "@/lib/look";

const EVENT = "wp-look-change";

function read(): Look {
  try {
    const l = localStorage.getItem(KEY);
    if (l === "trailhead" || l === "campfire" || l === "alpine") return l;
  } catch {
    // No storage: follow the phone.
  }
  return "auto";
}

function subscribe(onChange: () => void) {
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function setLook(look: Look) {
  try {
    if (look === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, look);
  } catch {
    // Not remembered, but still applied to this page.
  }
  if (look === "auto") document.documentElement.removeAttribute("data-look");
  else document.documentElement.setAttribute("data-look", look);
  window.dispatchEvent(new Event(EVENT));
}

/** The look chosen on this device, by name (the Look card's summary). */
export function LookName() {
  const current = useSyncExternalStore(subscribe, read, () => "auto" as Look);
  return <>{LOOKS.find((l) => l.value === current)?.label}</>;
}

/** The look picker on the profile page. */
export function LookPicker() {
  const current = useSyncExternalStore(subscribe, read, () => "auto" as Look);

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="sr-only">Look</legend>
      {LOOKS.map((l) => (
        <label
          key={l.value}
          className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border-[1.5px] bg-card px-3 py-2 ${
            current === l.value ? "border-ink" : "border-line"
          }`}
        >
          <input
            type="radio"
            name="look"
            value={l.value}
            checked={current === l.value}
            onChange={() => setLook(l.value)}
            className="size-[18px] accent-blaze"
          />
          <span
            aria-hidden
            className="size-6 shrink-0 rounded-full border border-black/20"
            style={{ background: `linear-gradient(90deg, ${l.swatch[0]} 50%, ${l.swatch[1]} 50%)` }}
          />
          <span className="flex flex-col">
            <span className="font-semibold">{l.label}</span>
            <span className="text-sm text-muted">{l.hint}</span>
          </span>
        </label>
      ))}
      <p className="text-sm text-muted">Saved on this device.</p>
    </fieldset>
  );
}
