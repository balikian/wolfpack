import { directionsUrl } from "@/lib/events";

/** A place on an event page: a dot, its name, and Directions (plus an optional link). */
export function Place({
  dot,
  name,
  lat,
  lng,
  when,
  caption,
  link,
}: {
  dot: "blaze" | "forest";
  name: string;
  lat: number | null;
  lng: number | null;
  when?: string | null;
  caption?: string | null;
  link?: { href: string; label: string } | null;
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        className={`mt-1.5 inline-block h-3.5 w-3.5 shrink-0 rounded-full ${dot === "blaze" ? "bg-blaze" : "bg-forest"}`}
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col">
        {caption && (
          <span className="text-xs font-bold uppercase tracking-wider text-muted">{caption}</span>
        )}
        <span className="font-semibold">{name}</span>
        {when && <span className="text-sm">{when}</span>}
        <span className="flex flex-wrap gap-x-4">
          {lat !== null && lng !== null && (
            <a
              href={directionsUrl(lat, lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold underline"
            >
              Directions
            </a>
          )}
          {link && (
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm font-semibold underline"
            >
              {link.label} ↗
            </a>
          )}
        </span>
      </div>
    </div>
  );
}
