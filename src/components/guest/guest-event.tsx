import { EVENT_KINDS, directionsUrl } from "@/lib/events";
import type { GuestEventView } from "@/lib/guests-server";
import { isWtaUrl } from "@/lib/trails";
import { formatDay, formatTime, formatWhen, SITE_TIME_ZONE_LABEL } from "@/lib/time";
import { MapView, type MapPoint } from "@/components/map-view";
import { Place } from "@/components/event-place";
import { NavIcon } from "@/components/icons";

/**
 * An event as guests see it: what, when, where, and who's coming by first
 * name. `answer` is the RSVP part (the form, or their own answer) and
 * `bring` the bring list; the page decides what goes in each.
 */
export function GuestEvent({
  view,
  now,
  answer,
  bring,
  footer,
}: {
  view: GuestEventView;
  now: Date;
  answer: React.ReactNode;
  bring: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { event } = view;
  const kind = EVENT_KINDS[event.kind];
  const isHike = event.kind === "hike";
  const hasMeetup = Boolean(event.meetup_name || event.meetup_at || event.meetup_lat !== null);
  const hasPlace = Boolean(event.location_name || event.lat !== null);

  const points: MapPoint[] = [];
  if (event.lat !== null && event.lng !== null) {
    points.push({ lat: event.lat, lng: event.lng, label: event.location_name ?? "Event", color: "blaze" });
  }
  if (event.meetup_lat !== null && event.meetup_lng !== null) {
    points.push({ lat: event.meetup_lat, lng: event.meetup_lng, label: event.meetup_name ?? "Meetup", color: "forest" });
  }

  return (
    <>
      <header className="flex flex-col gap-2" style={{ "--c": kind.color } as React.CSSProperties}>
        <span className="blaze">{kind.label}</span>
        <h1 className="display text-5xl break-words">{event.title}</h1>
        <p className="font-semibold">{formatWhen(event.starts_at, event.ends_at, now)}</p>
        <p className="text-xs text-muted">
          Times are {SITE_TIME_ZONE_LABEL}.{view.postedBy && ` From ${view.postedBy} and the Wolfpack.`}
        </p>
      </header>

      {hasMeetup && (
        <section className="flex flex-col gap-2">
          <div className="trail-sign">
            <small className="text-[11px] font-bold tracking-[0.16em] uppercase opacity-80">Meet here first</small>
            <b className="display text-[28px] leading-none">
              {event.meetup_name ?? "Meetup spot"}
              {event.meetup_at && ` · ${formatTime(event.meetup_at)}`}
            </b>
            {event.meetup_at && <span className="text-sm">{formatDay(event.meetup_at, now)}</span>}
          </div>
          {event.meetup_lat !== null && event.meetup_lng !== null && (
            <a
              href={directionsUrl(event.meetup_lat, event.meetup_lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-blaze px-4 font-semibold text-on-blaze"
            >
              <NavIcon />
              Directions to meetup
            </a>
          )}
        </section>
      )}

      {answer}

      {event.description && (
        <section className="whitespace-pre-wrap rounded-md border border-line bg-card p-3">{event.description}</section>
      )}

      {(hasPlace || event.trail_url || points.length > 0) && (
        <section className="flex flex-col gap-3">
          <h2 className="label">{isHike ? "The trail" : "Where"}</h2>
          {(hasPlace || event.trail_url) && (
            <Place
              dot="blaze"
              caption={isHike ? "Trailhead" : null}
              name={event.location_name ?? (isHike ? "Trailhead" : "Event location")}
              lat={event.lat}
              lng={event.lng}
              link={
                event.trail_url
                  ? { href: event.trail_url, label: isWtaUrl(event.trail_url) ? "WTA hike page" : "Trail info" }
                  : null
              }
            />
          )}
          {points.length > 0 && <MapView points={points} label={`Map of ${event.title}`} />}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="label">Who is coming</h2>
        <p>
          <span className="font-semibold">Going ({view.goingCount}):</span>{" "}
          {view.going.length ? view.going.join(", ") : <span className="text-muted">nobody yet</span>}
        </p>
        {view.maybe.length > 0 && (
          <p>
            <span className="font-semibold">Maybe:</span> {view.maybe.join(", ")}
          </p>
        )}
      </section>

      {view.hasBringList && bring}

      {footer}

      <p className="text-xs text-muted">
        The Wolfpack is a private group of friends. This page shows just this event, to people who have the link.
      </p>
    </>
  );
}
