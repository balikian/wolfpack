// Getting a photo ready in the browser, before it uploads: a 2048 px copy
// and a small thumbnail, both freshly encoded JPEGs. Drawing to a canvas and
// encoding again keeps only the pixels, so the camera's metadata (GPS
// included) never leaves the phone. The date it was taken is read first, so
// everyone's photos from a trip sort together.

import { localInputToIso } from "@/lib/time";

/** Long edge of the copy that's kept. */
const FULL_EDGE = 2048;
/** Short edge of the thumbnail (grid tiles are square, so crop room is fine). */
const THUMB_SHORT_EDGE = 400;

export type PreparedPhoto = {
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
  takenAt: string | null;
};

export class PhotoPrepError extends Error {}

export async function preparePhoto(file: File): Promise<PreparedPhoto> {
  const takenAt = await readTakenAt(file).catch(() => null);
  const img = await loadImage(file);
  try {
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h) throw new PhotoPrepError("That file isn't a photo this browser can open.");

    const fullScale = Math.min(1, FULL_EDGE / Math.max(w, h));
    const full = await encode(img, Math.round(w * fullScale), Math.round(h * fullScale), 0.85);
    const thumbScale = Math.min(1, THUMB_SHORT_EDGE / Math.min(w, h));
    const thumb = await encode(img, Math.round(w * thumbScale), Math.round(h * thumbScale), 0.75);
    return { full: full.blob, thumb: thumb.blob, width: full.width, height: full.height, takenAt };
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

// An <img> applies the photo's rotation (EXIF orientation) when drawn, in
// every current browser, and Safari can open iPhone HEIC photos this way.
export function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => {
      URL.revokeObjectURL(img.src);
      reject(
        new PhotoPrepError(
          /heic|heif/i.test(file.type) || /\.hei[cf]$/i.test(file.name)
            ? "This browser can't open HEIC photos. Try from your phone, or save it as a JPEG first."
            : "That file isn't a photo this browser can open.",
        ),
      );
    };
    img.src = URL.createObjectURL(file);
  });
}

async function encode(
  img: HTMLImageElement,
  width: number,
  height: number,
  quality: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new PhotoPrepError("Couldn't prepare the photo.");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  // Let the browser free the pixels now; phones are short on memory.
  canvas.width = canvas.height = 0;
  if (!blob) throw new PhotoPrepError("Couldn't prepare the photo.");
  return { blob, width, height };
}

/**
 * When the photo was taken, from its EXIF DateTimeOriginal (with the time
 * zone offset if the camera saved one; otherwise read as site time). Null
 * for photos without one, such as screenshots or non-JPEG files.
 */
async function readTakenAt(file: File): Promise<string | null> {
  const view = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;

  // Find the APP1 "Exif" segment.
  let at = 2;
  while (at + 4 <= view.byteLength) {
    const marker = view.getUint16(at);
    const size = view.getUint16(at + 2);
    if (marker === 0xffe1 && view.getUint32(at + 4) === 0x45786966) {
      return readExifDate(view, at + 10);
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
    at += 2 + size;
  }
  return null;
}

function readExifDate(view: DataView, tiff: number): string | null {
  const little = view.getUint16(tiff) === 0x4949;
  const u16 = (o: number) => view.getUint16(o, little);
  const u32 = (o: number) => view.getUint32(o, little);

  // Entries of one directory, as tag -> offset of the entry.
  const entries = (dir: number) => {
    const map = new Map<number, number>();
    const count = u16(dir);
    for (let i = 0; i < count; i++) map.set(u16(dir + 2 + i * 12), dir + 2 + i * 12);
    return map;
  };
  const ascii = (entry: number) => {
    const length = u32(entry + 4);
    const start = length > 4 ? tiff + u32(entry + 8) : entry + 8;
    let s = "";
    for (let i = 0; i < length && start + i < view.byteLength; i++) {
      const c = view.getUint8(start + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  };

  const ifd0 = entries(tiff + u32(tiff + 4));
  const exifPointer = ifd0.get(0x8769);
  if (exifPointer === undefined) return null;
  const exif = entries(tiff + u32(exifPointer + 8));
  const dateEntry = exif.get(0x9003); // DateTimeOriginal
  if (dateEntry === undefined) return null;

  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2})(?::(\d{2}))?/.exec(ascii(dateEntry));
  if (!m) return null;
  const [, y, mo, d, h, mi, s = "00"] = m;

  const offsetEntry = exif.get(0x9011); // OffsetTimeOriginal, like "-07:00"
  const offset = offsetEntry !== undefined ? ascii(offsetEntry) : "";
  if (/^[+-]\d{2}:\d{2}$/.test(offset)) {
    const ms = Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}${offset}`);
    return Number.isNaN(ms) ? null : new Date(ms).toISOString();
  }
  return localInputToIso(`${y}-${mo}-${d}T${h}:${mi}`);
}
