// A person's round profile photo, or their initials on a colour picked from
// their name when they haven't added one. Works on the server and in the
// browser. The name is usually written right beside it, so the picture
// itself is silent to screen readers unless a label is given.

/* eslint-disable @next/next/no-img-element -- served by /avatars after a membership check; see src/lib/avatars.ts */

// Not --forest: in the dark Campfire look that's the near-black top bar,
// and dark initials on it vanished.
const COLOURS = ["var(--moss)", "var(--river)", "var(--berry)", "var(--blaze)", "var(--gold)"];

/** "Scott Balikian" → "SB"; "Cher" → "C". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = Array.from(words[0])[0] ?? "";
  const last = words.length > 1 ? (Array.from(words[words.length - 1])[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** The person's colour (a CSS value): behind their initials, and tinting their chat messages. */
export function colourFor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return COLOURS[h % COLOURS.length];
}

export function Avatar({
  name,
  url,
  size = 32,
  label,
  className = "",
}: {
  /** The person's real name (for initials). */
  name: string;
  url: string | null;
  /** Width and height in CSS pixels. */
  size?: number;
  /** Read out by screen readers; leave out when the name is already beside it. */
  label?: string;
  className?: string;
}) {
  // No display class may come in through className: the photo is an
  // inline-block and the initials a centring grid, and two would fight.
  const box = `shrink-0 overflow-hidden rounded-full ${className}`;
  if (url) {
    return (
      <img
        src={url}
        alt={label ?? ""}
        width={size}
        height={size}
        loading="lazy"
        decoding="async"
        className={`${box} inline-block bg-line object-cover`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`${box} inline-grid place-items-center leading-none font-bold text-on-c select-none`}
      style={{ width: size, height: size, background: colourFor(name), fontSize: Math.max(9, Math.round(size * 0.4)) }}
    >
      {initials(name)}
    </span>
  );
}
