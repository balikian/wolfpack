"use client";

import "leaflet/dist/leaflet.css";
import { useEffect, useEffectEvent, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  MAX_ZOOM,
  PIN_ZOOM,
  addBaseLayers,
  loadLeaflet,
  pinIcon,
  type PinColor,
} from "./map-common";

/** A pin; with `href`, tapping it opens that page. */
export type MapPoint = { lat: number; lng: number; label: string; color: PinColor; href?: string };

/** A read-only map showing one or more pins. */
export function MapView({ points, label, tall = false }: { points: MapPoint[]; label: string; tall?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const key = JSON.stringify(points);
  const open = useEffectEvent((href: string) => router.push(href));

  useEffect(() => {
    let cancelled = false;
    let remove: (() => void) | undefined;
    const pts: MapPoint[] = JSON.parse(key);

    loadLeaflet().then((L) => {
      if (cancelled || !box.current || pts.length === 0) return;
      const m = L.map(box.current, { scrollWheelZoom: false, maxZoom: MAX_ZOOM });
      addBaseLayers(L, m);
      for (const p of pts) {
        const marker = L.marker([p.lat, p.lng], { icon: pinIcon(L, p.color), title: p.label, alt: p.label })
          .bindTooltip(p.label)
          .addTo(m);
        if (p.href) {
          const href = p.href;
          marker.on("click", () => open(href));
        }
      }
      if (pts.length === 1) {
        m.setView([pts[0].lat, pts[0].lng], PIN_ZOOM);
      } else {
        m.fitBounds(
          pts.map((p) => [p.lat, p.lng] as [number, number]),
          { padding: [40, 40], maxZoom: PIN_ZOOM },
        );
      }
      remove = () => m.remove();
    });

    return () => {
      cancelled = true;
      remove?.();
    };
  }, [key]);

  return (
    <div
      ref={box}
      role="region"
      aria-label={label}
      className={`isolate w-full overflow-hidden rounded-md border border-line ${tall ? "h-96" : "h-64"}`}
    />
  );
}
