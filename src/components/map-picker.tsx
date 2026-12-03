"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import {
  DEFAULT_CENTER,
  DEFAULT_ZOOM,
  PIN_ZOOM,
  MAX_ZOOM,
  addBaseLayers,
  loadLeaflet,
  pinIcon,
  type PinColor,
} from "./map-common";

export type Pin = { lat: number; lng: number } | null;
/** A place to move the map to without dropping a pin. A new object moves it again. */
export type MapTarget = { lat: number; lng: number } | null;

// How close "move the map to" goes: close enough to see trails and creeks.
const TARGET_ZOOM = 15;

const round = (n: number) => Math.round(n * 1e6) / 1e6;

/**
 * A map with one pin, which the parent owns (`pin`, `onPinChange`). Tap the
 * map to drop it; drag it to adjust. When the parent moves the pin (say,
 * from a place search) the map flies there. The pin goes into two hidden
 * inputs (`latName`, `lngName`) so it submits with the surrounding form.
 */
export function MapPicker({
  latName,
  lngName,
  pin,
  onPinChange,
  color = "blaze",
  label,
  target = null,
}: {
  latName: string;
  lngName: string;
  pin: Pin;
  onPinChange: (pin: Pin) => void;
  color?: PinColor;
  label: string;
  target?: MapTarget;
}) {
  const box = useRef<HTMLDivElement>(null);
  const lib = useRef<typeof Leaflet | null>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const marker = useRef<Leaflet.Marker | null>(null);
  // Set when the pin moved on the map itself, so the map doesn't re-centre.
  const movedOnMap = useRef(false);
  const [locating, setLocating] = useState(false);
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  // "failed" when the map code can't load (no signal and not kept on the phone).
  const [mapState, setMapState] = useState<"loading" | "ready" | "failed">("loading");

  const fromMap = useEffectEvent((ll: { lat: number; lng: number }) => {
    movedOnMap.current = true;
    onPinChange({ lat: round(ll.lat), lng: round(ll.lng) });
  });

  // Puts the marker where `pin` says, optionally moving the map to it.
  const showPin = useEffectEvent((recenter: boolean) => {
    const L = lib.current;
    const m = map.current;
    if (!L || !m) return;
    if (!pin) {
      marker.current?.remove();
      marker.current = null;
      return;
    }
    if (marker.current) {
      marker.current.setLatLng(pin);
    } else {
      marker.current = L.marker(pin, { icon: pinIcon(L, color), draggable: true })
        .on("dragend", (e) => fromMap((e.target as Leaflet.Marker).getLatLng()))
        .addTo(m);
    }
    if (recenter) m.setView([pin.lat, pin.lng], Math.max(m.getZoom(), PIN_ZOOM));
  });

  useEffect(() => {
    let cancelled = false;
    loadLeaflet().then((L) => {
      if (cancelled || !box.current || map.current) return;
      setMapState("ready");
      // Scroll-wheel zoom is on here (unlike the read-only maps): finding the
      // exact spot means zooming a lot.
      const m = L.map(box.current, { maxZoom: MAX_ZOOM }).setView(DEFAULT_CENTER, DEFAULT_ZOOM);
      addBaseLayers(L, m);
      m.on("click", (e: Leaflet.LeafletMouseEvent) => fromMap(e.latlng));
      lib.current = L;
      map.current = m;
      showPin(true);
    }, () => {
      if (!cancelled) setMapState("failed");
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  useEffect(() => {
    const recenter = !movedOnMap.current;
    movedOnMap.current = false;
    showPin(recenter);
  }, [pin]);

  useEffect(() => {
    if (target) map.current?.setView([target.lat, target.lng], TARGET_ZOOM);
  }, [target]);

  // Drops the pin wherever the + in the middle of the map is.
  function pinAtCenter() {
    const m = map.current;
    if (!m) return;
    const c = m.getCenter();
    onPinChange({ lat: round(c.lat), lng: round(c.lng) });
  }

  function locateMe() {
    if (!navigator.geolocation) {
      setNote({ text: "This browser can't share its location.", bad: true });
      return;
    }
    setLocating(true);
    setNote(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        onPinChange({ lat: round(pos.coords.latitude), lng: round(pos.coords.longitude) });
        const meters = Math.round(pos.coords.accuracy);
        setNote(
          meters <= 50
            ? { text: `Got your location, accurate to about ${meters} m.`, bad: false }
            : {
                text: `Only accurate to about ${meters} m so far. Wait a moment and press "I'm here now" again, or drag the pin.`,
                bad: true,
              },
        );
      },
      () => {
        setLocating(false);
        setNote({ text: "Couldn't get your location. Check that location is on for this site, or tap the map.", bad: true });
      },
      // With no signal the phone finds itself by GPS alone, which takes longer.
      { enableHighAccuracy: true, timeout: 30000, maximumAge: 0 },
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <div
          ref={box}
          role="application"
          aria-label={label}
          className="isolate h-64 w-full overflow-hidden rounded-md border border-line"
        />
        {!pin && mapState === "ready" && (
          // A + marking the middle of the map, where "Put the pin here" drops it.
          <svg
            aria-hidden
            viewBox="0 0 32 32"
            className="pointer-events-none absolute top-1/2 left-1/2 z-10 size-8 -translate-x-1/2 -translate-y-1/2 drop-shadow"
          >
            <path d="M16 2v28M2 16h28" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
            <path d="M16 2v28M2 16h28" stroke="var(--blaze)" strokeWidth="3" strokeLinecap="round" />
          </svg>
        )}
      </div>
      <input type="hidden" name={latName} value={pin?.lat ?? ""} />
      <input type="hidden" name={lngName} value={pin?.lng ?? ""} />
      <p className="text-sm text-muted">
        {pin && mapState === "failed"
          ? `Pin set at ${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}. You can fine-tune it on the map once you have signal.`
          : pin
            ? "Drag the pin to fine-tune it, or tap somewhere else on the map to move it."
            : mapState === "failed"
            ? "No pin yet. The map can't load without signal, but \"I'm here now\" still records exactly where you are."
            : "No pin yet. Tap the map where it is, or move the map until the + is on it and press \"Put the pin here\"."}
      </p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {!pin && mapState === "ready" && (
          <button
            type="button"
            onClick={pinAtCenter}
            className="min-h-9 rounded-md bg-blaze px-3 font-semibold text-on-blaze"
          >
            Put the pin here
          </button>
        )}
        <button
          type="button"
          onClick={locateMe}
          disabled={locating}
          className="min-h-9 rounded-md border border-line px-3 font-semibold disabled:opacity-60"
        >
          {locating ? "Finding you…" : "I'm here now"}
        </button>
        {pin && (
          <button
            type="button"
            onClick={() => onPinChange(null)}
            className="min-h-9 rounded-md border border-line px-3 font-semibold"
          >
            Clear pin
          </button>
        )}
      </div>
      {note && <p className={`text-sm ${note.bad ? "text-danger" : "text-muted"}`}>{note.text}</p>}
    </div>
  );
}
