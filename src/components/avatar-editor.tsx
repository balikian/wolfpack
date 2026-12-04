"use client";

import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { loadImage, PhotoPrepError } from "@/lib/photo-prep";
import { uploadErrorText } from "@/lib/photo-upload";
import { AVATAR_SIZE, newAvatarPath } from "@/lib/avatars";
import { setMyAvatar } from "@/app/(app)/profile/actions";
import { Avatar } from "@/components/avatar";

/* eslint-disable @next/next/no-img-element -- a local file being cropped, never uploaded as is */

/**
 * Your profile photo, with buttons to add, change or remove it. A picked
 * photo opens in a cropper first; only the square you choose is uploaded,
 * freshly encoded (so the camera's metadata stays on the phone).
 */
export function AvatarEditor({
  meId,
  name,
  url,
  doneHref,
  tone = "card",
}: {
  meId: string;
  /** Your real name, for the initials shown until there's a photo. */
  name: string;
  url: string | null;
  /** Where to go once a photo is saved (the welcome step). */
  doneHref?: string;
  /** "badge" for the dark sign-in style screens. */
  tone?: "card" | "badge";
}) {
  const router = useRouter();
  const [picked, setPicked] = useState<HTMLImageElement | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, startRemoving] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const busy = saving || removing;
  const button = `inline-flex min-h-11 items-center rounded-md border px-4 font-semibold disabled:opacity-60 ${
    tone === "badge" ? "border-current/40" : "border-line"
  }`;

  async function pick(file: File) {
    setError(null);
    try {
      setPicked(await loadImage(file));
    } catch (err) {
      setError(err instanceof PhotoPrepError ? err.message : "That file isn't a photo this browser can open.");
    }
  }

  function close() {
    if (picked) URL.revokeObjectURL(picked.src);
    setPicked(null);
  }

  async function save(photo: Blob) {
    setError(null);
    setSaving(true);
    try {
      const path = newAvatarPath(meId);
      // A new name every time, so it never replaces a file someone's browser kept.
      const { error: uploadError } = await createClient()
        .storage.from("photos")
        .upload(path, photo, { contentType: "image/jpeg", upsert: false, cacheControl: "31536000" });
      if (uploadError) throw uploadError;
      const result = await setMyAvatar(path);
      if (result.error) {
        setError(result.error);
        return;
      }
      close();
      if (doneHref) router.push(doneHref);
    } catch (err) {
      console.error("profile photo upload failed", err);
      setError(uploadErrorText(err));
    } finally {
      setSaving(false);
    }
  }

  function remove() {
    if (!window.confirm("Remove your profile photo?")) return;
    setError(null);
    startRemoving(async () => {
      const result = await setMyAvatar(null);
      if (result.error) setError(result.error);
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar name={name} url={url} size={96} label={url ? "Your profile photo" : undefined} />
      <div className="flex flex-col items-start gap-2">
        <div className="flex flex-wrap gap-2">
          <label className={`${button} ${busy ? "opacity-60" : "cursor-pointer"}`}>
            {url ? "Change photo" : "Add a photo"}
            <input
              type="file"
              accept="image/*"
              disabled={busy}
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void pick(file);
              }}
            />
          </label>
          {url && (
            <button type="button" onClick={remove} disabled={busy} className={button}>
              {removing ? "Removing…" : "Remove"}
            </button>
          )}
        </div>
        {error && (
          <p role="alert" className={`text-sm ${tone === "badge" ? "text-[#ffb38a]" : "text-danger"}`}>
            {error}
          </p>
        )}
      </div>
      {picked && <Cropper img={picked} saving={saving} onCancel={close} onSave={save} />}
    </div>
  );
}

/** Where the photo sits: the image point at the frame's centre, and the zoom (1 = just fills the frame). */
type View = { cx: number; cy: number; zoom: number };

const MAX_ZOOM = 4;

/**
 * Full screen: the photo behind a round window. Drag to move it, pinch or
 * scroll (or the slider) to zoom; arrow keys and +/- work too.
 */
function Cropper({
  img,
  saving,
  onCancel,
  onSave,
}: {
  img: HTMLImageElement;
  saving: boolean;
  onCancel: () => void;
  onSave: (photo: Blob) => void;
}) {
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(0);
  // Start centred across, and a little above the middle on tall photos,
  // where faces usually are.
  const [view, setView] = useState<View>(() => ({
    cx: w / 2,
    cy: h > w ? Math.max(w / 2, h * 0.4) : h / 2,
    zoom: 1,
  }));
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  // The frame's size follows the screen.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The page behind doesn't scroll while this is open; Escape closes it.
  const onEscape = useEffectEvent((e: KeyboardEvent) => {
    if (e.key === "Escape" && !saving) onCancel();
  });
  useEffect(() => {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const listener = (e: KeyboardEvent) => onEscape(e);
    window.addEventListener("keydown", listener);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener("keydown", listener);
    };
  }, []);

  const base = size / Math.min(w, h);

  /** Keeps the frame covered by the photo. */
  function clamp(v: View): View {
    const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom));
    const half = size / (2 * base * zoom);
    return {
      zoom,
      cx: Math.min(w - half, Math.max(half, v.cx)),
      cy: Math.min(h - half, Math.max(half, v.cy)),
    };
  }

  /** Zooms by a factor, keeping the point (px, py) of the frame where it is. */
  function zoomAt(v: View, factor: number, px: number, py: number): View {
    const scale = base * v.zoom;
    const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom * factor));
    const next = base * zoom;
    const ix = v.cx + (px - size / 2) / scale;
    const iy = v.cy + (py - size / 2) / scale;
    return clamp({ zoom, cx: ix - (px - size / 2) / next, cy: iy - (py - size / 2) / next });
  }

  function local(e: { clientX: number; clientY: number }) {
    const r = stage.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function onPointerMove(e: React.PointerEvent) {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const now = local(e);
    const others = [...pointers.current.entries()].filter(([id]) => id !== e.pointerId).map(([, p]) => p);
    pointers.current.set(e.pointerId, now);
    setView((v) => {
      if (others.length === 0) {
        const scale = base * v.zoom;
        return clamp({ ...v, cx: v.cx - (now.x - prev.x) / scale, cy: v.cy - (now.y - prev.y) / scale });
      }
      // Two fingers: zoom by how much they spread, around where they are,
      // and move with them.
      const o = others[0];
      const before = Math.hypot(prev.x - o.x, prev.y - o.y);
      const after = Math.hypot(now.x - o.x, now.y - o.y);
      if (!before) return v;
      const mid0 = { x: (prev.x + o.x) / 2, y: (prev.y + o.y) / 2 };
      const mid1 = { x: (now.x + o.x) / 2, y: (now.y + o.y) / 2 };
      const zoomed = zoomAt(v, after / before, mid1.x, mid1.y);
      const scale = base * zoomed.zoom;
      return clamp({ ...zoomed, cx: zoomed.cx - (mid1.x - mid0.x) / scale, cy: zoomed.cy - (mid1.y - mid0.y) / scale });
    });
  }

  function release(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    const step = 12 / (base * view.zoom);
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (moves[e.key]) {
      e.preventDefault();
      const [dx, dy] = moves[e.key];
      setView((v) => clamp({ ...v, cx: v.cx + dx, cy: v.cy + dy }));
    } else if (e.key === "+" || e.key === "=") {
      setView((v) => zoomAt(v, 1.1, size / 2, size / 2));
    } else if (e.key === "-") {
      setView((v) => zoomAt(v, 1 / 1.1, size / 2, size / 2));
    }
  }

  async function save() {
    const v = clamp(view);
    const scale = base * v.zoom;
    const side = size / scale;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, v.cx - side / 2, v.cy - side / 2, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    canvas.width = canvas.height = 0;
    if (blob) onSave(blob);
  }

  const v = size ? clamp(view) : view;
  const scale = base * v.zoom;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Fit your photo in the circle"
      className="fixed inset-0 z-[1200] flex flex-col items-center justify-center gap-5 bg-black px-4 py-6 text-white"
    >
      <p className="text-center text-sm opacity-80">Drag to move it. Pinch, scroll or use the slider to zoom.</p>
      <div
        ref={stage}
        tabIndex={0}
        aria-label="Photo position. Arrow keys move it; plus and minus zoom."
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, local(e));
        }}
        onPointerMove={onPointerMove}
        onPointerUp={release}
        onPointerCancel={release}
        onWheel={(e) => {
          const p = local(e);
          setView((cur) => zoomAt(cur, Math.exp(-e.deltaY * 0.0015), p.x, p.y));
        }}
        onKeyDown={onKeyDown}
        className="relative aspect-square w-[min(100%,22rem)] cursor-grab touch-none overflow-hidden rounded-md bg-neutral-900 select-none active:cursor-grabbing"
      >
        {size > 0 && (
          <img
            src={img.src}
            alt=""
            draggable={false}
            className="absolute top-0 left-0 max-w-none"
            style={{
              width: w * scale,
              height: h * scale,
              transform: `translate(${size / 2 - v.cx * scale}px, ${size / 2 - v.cy * scale}px)`,
            }}
          />
        )}
        {/* Darkens the corners, outside the circle. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-white/80"
          style={{ boxShadow: "0 0 0 100vmax rgb(0 0 0 / 0.55)" }}
        />
      </div>
      <label className="flex w-[min(100%,22rem)] items-center gap-3 text-sm">
        <span className="shrink-0">Zoom</span>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.01}
          value={v.zoom}
          onChange={(e) => {
            const zoom = Number(e.target.value);
            setView((cur) => zoomAt(cur, zoom / cur.zoom, size / 2, size / 2));
          }}
          className="flex-1 accent-blaze"
        />
      </label>
      <div className="flex gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="min-h-11 rounded-md border border-white/40 px-4 font-semibold disabled:opacity-60"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !size}
          className="min-h-11 rounded-md bg-blaze px-5 font-semibold text-on-blaze disabled:opacity-60"
        >
          {saving ? "Saving…" : "Use this photo"}
        </button>
      </div>
    </div>
  );
}
