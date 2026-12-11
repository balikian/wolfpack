import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import type { Metadata } from "next";
import { requireMember } from "@/lib/members";
import { createClient } from "@/lib/supabase/server";
import { isUuid, type Circle } from "@/lib/circles";
import {
  EVENT_COLUMNS,
  EVENT_KINDS,
  directionsUrl,
  eventEndMs,
  eventNights,
  eventPhase,
  type EventRow,
  type Rsvp,
} from "@/lib/events";
import { isWtaUrl } from "@/lib/trails";
import { formatDay, formatTime, formatWhen, SITE_TIME_ZONE_LABEL } from "@/lib/time";
import { ActionButton } from "@/components/action-button";
import { MapView, type MapPoint } from "@/components/map-view";
import { Place } from "@/components/event-place";
import { ShareLink } from "./share-link";
import { InviteForm } from "./invite-form";
import { removeGuest } from "../share-actions";
import { withExtra, type Guest } from "@/lib/guests";
import { RsvpButtons } from "./rsvp-buttons";
import { CheckInButtons } from "./check-in-buttons";
import { Crew } from "./crew";
import { loadAttendance, loadPointValues } from "@/lib/points-server";
import { checkIn } from "../attendance-actions";
import { Rides } from "./rides";
import { BringList } from "./bring-list";
import { loadEventExtras } from "@/lib/event-extras-server";
import { ChatRoom } from "@/components/chat/chat-room";
import { MarkSeen } from "@/components/unread";
import { PhotoGrid } from "@/components/photos/photo-grid";
import { PhotoUploader } from "@/components/photos/photo-uploader";
import { EventPoster } from "@/components/photos/event-poster";
import { loadPhotos, loadPhotoSpace } from "@/lib/photos";
import { loadChat, chatPeople } from "@/lib/chat";
import { deleteEvent } from "../actions";
import { NavIcon } from "@/components/icons";
import { fullName } from "@/lib/names";
import { avatarUrl } from "@/lib/avatars";
import { Avatar } from "@/components/avatar";

export const metadata: Metadata = { title: "Event" };

type MemberName = {
  id: string;
  display_name: string;
  pack_name: string | null;
  status: string;
  avatar_path: string | null;
};

export default function EventPage({ params }: PageProps<"/events/[id]">) {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-4 py-6">
      <nav>
        <Link href="/events" className="text-sm font-semibold underline">
          ‹ All events
        </Link>
      </nav>
      <Suspense fallback={<p>Loading…</p>}>
        <EventContent params={params} />
      </Suspense>
    </main>
  );
}

async function EventContent({ params }: { params: Promise<{ id: string }> }) {
  const me = await requireMember();
  const { id } = await params;
  if (!isUuid(id)) notFound();
  await connection();
  const now = new Date();

  const supabase = await createClient();
  // An event this person can't see comes back empty, the same as one that
  // doesn't exist.
  const { data: event } = await supabase
    .from("events")
    .select(`${EVENT_COLUMNS}, poster_photo_id`)
    .eq("id", id)
    .maybeSingle<EventRow & { poster_photo_id: string | null }>();
  if (!event) notFound();

  const { carpools: hasCarpools, bringList: hasBringList, crew: crewType } = EVENT_KINDS[event.kind];
  const [
    { data: rsvps },
    { data: members },
    { data: circle },
    chat,
    photos,
    space,
    extras,
    attendance,
    pointValues,
    { data: circleMembers },
    { data: viewers },
    { data: share },
    { data: guestRows },
    { data: contacts },
    { data: report },
  ] = await Promise.all([
    supabase
      .from("event_rsvps")
      .select("event_id, member_id, status")
      .eq("event_id", id)
      .returns<Rsvp[]>(),
    supabase.from("members").select("id, display_name, pack_name, status, avatar_path").returns<MemberName[]>(),
    event.circle_id
      ? supabase
          .from("circles")
          .select("id, name, emoji, kind")
          .eq("id", event.circle_id)
          .maybeSingle<Circle>()
      : Promise.resolve({ data: null }),
    loadChat({ room: "event", eventId: id }),
    loadPhotos({ eventId: id }, me),
    loadPhotoSpace(),
    hasCarpools || hasBringList ? loadEventExtras(id) : null,
    loadAttendance(id),
    crewType ? loadPointValues() : [],
    // Who can be named chef or host on a circle's event: its members.
    event.circle_id
      ? supabase.from("circle_members").select("member_id").eq("circle_id", event.circle_id).returns<{ member_id: string }[]>()
      : Promise.resolve({ data: null }),
    // Who has opened it: only for the person who made it (event_viewers).
    event.created_by === me.id
      ? supabase.rpc("event_viewers", { event: id }).then(({ data, error }) => {
          if (error) console.error("event_viewers failed", error);
          return { data: (data ?? []) as Viewer[] };
        })
      : Promise.resolve({ data: null }),
    supabase.from("event_shares").select("token").eq("event_id", id).maybeSingle<{ token: string }>(),
    supabase
      .from("event_guests")
      .select("id, name, status, extra")
      .eq("event_id", id)
      .order("created_at")
      .returns<Guest[]>(),
    // This member's own saved contacts, for inviting by email.
    supabase
      .from("member_contacts")
      .select("email, name")
      .order("name")
      .returns<{ email: string; name: string }[]>(),
    supabase
      .from("trip_reports")
      .select("id, title, author_id")
      .eq("event_id", id)
      .maybeSingle<{ id: string; title: string; author_id: string | null }>(),
  ]);
  const guests = guestRows ?? [];
  const guestNames = new Map(guests.map((g) => [g.id, g.name]));

  const byId = new Map((members ?? []).map((m) => [m.id, m]));
  const peopleById = chatPeople(members ?? []);
  const nameOf = new Map((members ?? []).map((m) => [m.id, fullName(m)]));
  const activeIds = new Set(
    (members ?? []).filter((m) => m.status === "active").map((m) => m.id),
  );
  const answers = (rsvps ?? []).filter((r) => activeIds.has(r.member_id));
  const people = (status: Rsvp["status"]): Person[] =>
    answers
      .filter((r) => r.status === status)
      .flatMap((r) => {
        const m = byId.get(r.member_id);
        return m ? [{ id: m.id, name: fullName(m), realName: m.display_name, avatar: avatarUrl(m.avatar_path) }] : [];
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  const going = people("going");
  const maybe = people("maybe");
  const cant = people("no");
  const mine = answers.find((r) => r.member_id === me.id)?.status ?? null;

  const canEdit = event.created_by === me.id || me.role === "admin";
  const poster = photos.find((p) => p.id === event.poster_photo_id) ?? null;
  const spaceFull = space.used >= space.limit;
  const isOver = eventEndMs(event) < now.getTime();
  const phase = eventPhase(event, now);
  const isAdmin = me.role === "admin";
  const checkedIn = new Map(
    attendance.checkIns.filter((c) => activeIds.has(c.member_id)).map((c) => [c.member_id, c.attended]),
  );
  const myCheckIn = checkedIn.get(me.id) ?? null;
  const inCircle = circleMembers ? new Set(circleMembers.map((m) => m.member_id)) : null;
  const crewChoices = (members ?? [])
    .filter((m) => m.status === "active" && (!inCircle || inCircle.has(m.id)))
    .map((m) => ({ id: m.id, name: fullName(m) }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const kind = EVENT_KINDS[event.kind];
  const postedBy = event.created_by ? nameOf.get(event.created_by) : undefined;

  const points: MapPoint[] = [];
  if (event.lat !== null && event.lng !== null) {
    points.push({
      lat: event.lat,
      lng: event.lng,
      label: event.location_name ?? "Event",
      color: "blaze",
    });
  }
  if (event.meetup_lat !== null && event.meetup_lng !== null) {
    points.push({
      lat: event.meetup_lat,
      lng: event.meetup_lng,
      label: event.meetup_name ?? "Meetup",
      color: "forest",
    });
  }
  const hasMeetup = Boolean(event.meetup_name || event.meetup_at || event.meetup_lat !== null);
  const hasPlace = Boolean(event.location_name || event.lat !== null);
  const isHike = event.kind === "hike";

  return (
    <>
      <MarkSeen place="event" id={event.id} />
      <header className="flex flex-col gap-2" style={{ "--c": kind.color } as React.CSSProperties}>
        <span className="blaze">
          {kind.label} · {circle ? `${circle.emoji ?? "◯"} ${circle.name}` : "Whole pack"}
        </span>
        <h1 className="display text-5xl break-words">{event.title}</h1>
        <p className="font-semibold">{formatWhen(event.starts_at, event.ends_at, now)}</p>
        <p className="text-xs text-muted">
          Times are {SITE_TIME_ZONE_LABEL}.{postedBy && ` Posted by ${postedBy}.`}
        </p>
      </header>

      <EventPoster
        eventId={event.id}
        meId={me.id}
        poster={poster}
        canEdit={canEdit}
        full={spaceFull}
        hasPhotos={photos.length > 0}
      />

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

      {phase === "before" && (
        <section className="flex flex-col gap-2">
          <h2 className="label">Are you in?</h2>
          <RsvpButtons eventId={event.id} current={mine} />
        </section>
      )}
      {phase === "check-in" && (
        <section className="flex flex-col gap-2">
          <h2 className="label">Were you there?</h2>
          <CheckInButtons eventId={event.id} memberId={me.id} current={myCheckIn} />
          <p className="text-xs text-muted">
            Check-in counts for points. It&apos;s open until 48 hours after the end.
          </p>
        </section>
      )}

      {event.description && (
        <section className="whitespace-pre-wrap rounded-md border border-line bg-card p-3">
          {event.description}
        </section>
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
                  ? {
                      href: event.trail_url,
                      label: isWtaUrl(event.trail_url) ? "WTA hike page" : "Trail info",
                    }
                  : null
              }
            />
          )}
          {points.length > 0 && <MapView points={points} label={`Map of ${event.title}`} />}
        </section>
      )}

      {phase === "before" ? (
        <section className="flex flex-col gap-2">
          <h2 className="label">Who is coming</h2>
          <Faces label="Going" people={going} />
          {maybe.length > 0 && <Faces label="Maybe" people={maybe} />}
          {cant.length > 0 && <PeopleLine label="Can't go" names={cant.map((p) => p.name)} />}
          <GuestLines guests={guests} />
          {viewers && (
            <PeopleLine
              label="Seen it, no answer yet"
              names={viewers
                .filter((v) => !answers.some((a) => a.member_id === v.member_id))
                .flatMap((v) => nameOf.get(v.member_id) ?? [])
                .sort((a, b) => a.localeCompare(b))}
              empty="nobody"
            />
          )}
        </section>
      ) : (
        <WhoWasThere
          eventId={event.id}
          checkedIn={checkedIn}
          going={going}
          maybe={maybe}
          cant={cant}
          byId={byId}
          open={phase === "check-in"}
          canMark={phase === "check-in" && canEdit}
          meId={me.id}
        />
      )}
      {phase !== "before" && <GuestLines guests={guests} after />}

      {canEdit && guests.length > 0 && <ManageGuests guests={guests} />}

      {!isOver && (
        <ShareLink
          eventId={event.id}
          title={event.title}
          token={share?.token ?? null}
          canManage={canEdit}
          circleName={circle?.name ?? null}
        />
      )}
      {phase === "before" && <InviteForm eventId={event.id} contacts={contacts ?? []} />}

      {viewers && <SeenBy viewers={viewers} nameOf={nameOf} now={now} />}

      {crewType && (
        <Crew
          eventId={event.id}
          type={crewType}
          nights={crewType === "kitchen" ? eventNights(event) : 1}
          startsAt={event.starts_at}
          crew={attendance.crew}
          people={peopleById}
          choices={crewChoices}
          editable={phase !== "after" || isAdmin}
          values={Object.fromEntries(pointValues.map((v) => [v.key, v.points]))}
          now={now}
        />
      )}

      {extras && (
        <>
          {/* Carpool notifications open #rides. */}
          {hasCarpools && (
            <Rides
              eventId={event.id}
              cars={extras.cars}
              needRide={extras.needRide}
              people={peopleById}
              meId={me.id}
              isAdmin={me.role === "admin"}
              isOver={isOver}
              now={now}
            />
          )}
          {hasBringList && (
            <BringList
              eventId={event.id}
              items={extras.items}
              people={peopleById}
              guestNames={guestNames}
              meId={me.id}
              canEditEvent={canEdit}
              isOver={isOver}
            />
          )}
        </>
      )}

      {/* The Photos page links to #photos. */}
      <section id="photos" className="flex scroll-mt-20 flex-col gap-2">
        <h2 className="label">Photos{photos.length > 0 && ` (${photos.length})`}</h2>
        <PhotoGrid
          photos={photos}
          emptyText={isOver ? "No photos yet. Got any from the day?" : "Photos from the day go here."}
          poster={canEdit ? { eventId: event.id, currentId: poster?.id ?? null } : undefined}
        />
        <PhotoUploader place={{ eventId: event.id }} meId={me.id} full={spaceFull} />
      </section>

      {phase !== "before" && (
        <section className="flex flex-col gap-2">
          <h2 className="label">Trip report</h2>
          {report ? (
            <Link
              href={`/reports/${report.id}`}
              className="flex items-center gap-3 rounded-md border border-line bg-card p-3"
            >
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold">{report.title}</span>
                <span className="text-xs text-muted">
                  By {(report.author_id && nameOf.get(report.author_id)) ?? "someone"}
                </span>
              </span>
              <span className="text-muted" aria-hidden>
                ›
              </span>
            </Link>
          ) : (
            <>
              <Link
                href={`/reports/new?event=${event.id}`}
                className="inline-flex min-h-11 items-center self-start rounded-md border-[1.5px] border-blaze px-4 font-semibold"
              >
                Write the trip report
              </Link>
              <p className="text-xs text-muted">
                One per event: how it went, conditions, stats and the best photos. Others can add theirs as
                comments. It counts for points.
              </p>
            </>
          )}
        </section>
      )}

      {/* Chat notifications open #chat. */}
      <section id="chat" className="flex scroll-mt-20 flex-col gap-2">
        <h2 className="label">Chat</h2>
        <ChatRoom
          target={{ room: "event", eventId: event.id }}
          initial={chat.messages}
          more={chat.more}
          people={peopleById}
          meId={me.id}
          isAdmin={me.role === "admin"}
          nowIso={now.toISOString()}
          emptyText={isHike ? "No messages yet. Ask about carpools or gear." : "No messages yet."}
        />
        <p className="text-xs text-muted">
          {circle
            ? `Only people in ${circle.name} can see this chat.`
            : "Everyone in the pack can see this chat."}
        </p>
      </section>

      {canEdit && (
        <section className="flex flex-wrap items-start gap-2">
          <Link
            href={`/events/${event.id}/edit`}
            className="inline-flex min-h-9 items-center rounded-md border border-line px-3 text-sm font-semibold"
          >
            Edit
          </Link>
          <ActionButton
            action={deleteEvent.bind(null, event.id)}
            label="Delete"
            pendingLabel="Deleting…"
            variant="danger"
            confirmText={`Delete "${event.title}"? Everyone's answers${photos.length ? ", its photos" : ""} and its chat go with it.${report ? " Its trip report stays, without the event's photos." : ""} This can't be undone.`}
          />
        </section>
      )}
    </>
  );
}

type Person = { id: string; name: string; realName: string; avatar: string | null };

type Viewer = { member_id: string; seen_at: string };

/** Guests (people outside the pack who answered from the share link). */
function GuestLines({ guests, after = false }: { guests: Guest[]; after?: boolean }) {
  const names = (status: Guest["status"]) =>
    guests
      .filter((g) => g.status === status)
      .map((g) => withExtra(g.name, g.extra))
      .sort((a, b) => a.localeCompare(b));
  const going = names("going");
  const maybe = names("maybe");
  const invited = guests
    .filter((g) => g.status === null)
    .map((g) => g.name)
    .sort((a, b) => a.localeCompare(b));
  if (after) return going.length > 0 ? <PeopleLine label="Guests who said they'd come" names={going} /> : null;
  return (
    <>
      {going.length > 0 && <PeopleLine label="Guests going" names={going} />}
      {maybe.length > 0 && <PeopleLine label="Guests maybe" names={maybe} />}
      {invited.length > 0 && <PeopleLine label="Invited, no answer yet" names={invited} />}
    </>
  );
}

/** For the event's maker or an admin: every guest, with a way to take one off. */
function ManageGuests({ guests }: { guests: Guest[] }) {
  const said = (s: Guest["status"]) => (s === null ? "invited" : { going: "in", maybe: "maybe", no: "can't" }[s]);
  return (
    <details className="rounded-md border border-line bg-card px-3 py-2">
      <summary className="cursor-pointer font-semibold">Guest list ({guests.length})</summary>
      <ul className="mt-2 flex flex-col gap-2 text-sm">
        {guests.map((g) => (
          <li key={g.id} className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              {withExtra(g.name, g.extra)} <span className="text-muted">· {said(g.status)}</span>
            </span>
            <ActionButton
              action={removeGuest.bind(null, g.id)}
              label="Remove"
              pendingLabel="Removing…"
              variant="danger"
              confirmText={`Take ${g.name} off the guest list? Their own link stops working.`}
            />
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Going and Maybe: each person's photo with their name. */
function Faces({ label, people }: { label: string; people: Person[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="font-semibold">
        {label} ({people.length}){people.length === 0 && <span className="font-normal text-muted">: nobody yet</span>}
      </p>
      {people.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-2">
          {people.map((p) => (
            <li key={p.id} className="flex min-w-0 items-center gap-2">
              <Avatar name={p.realName} url={p.avatar} size={32} />
              <span className="text-sm">{p.name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Once it has started: who checked in as there, who said they'd come but
 * hasn't checked in, and who couldn't make it. The event's maker or an
 * admin can check people in while it's open.
 */
function WhoWasThere({
  eventId,
  checkedIn,
  going,
  maybe,
  cant,
  byId,
  open,
  canMark,
  meId,
}: {
  eventId: string;
  checkedIn: Map<string, boolean>;
  going: Person[];
  maybe: Person[];
  cant: Person[];
  byId: Map<string, MemberName>;
  open: boolean;
  canMark: boolean;
  meId: string;
}) {
  const person = (id: string): Person[] => {
    const m = byId.get(id);
    return m ? [{ id, name: fullName(m), realName: m.display_name, avatar: avatarUrl(m.avatar_path) }] : [];
  };
  const byName = (a: Person, b: Person) => a.name.localeCompare(b.name);
  const there = [...checkedIn].filter(([, yes]) => yes).flatMap(([id]) => person(id)).sort(byName);
  const notThere = [...checkedIn].filter(([, yes]) => !yes).flatMap(([id]) => person(id));
  const waiting = [...going, ...maybe].filter((p) => !checkedIn.has(p.id)).sort(byName);
  const couldnt = [...notThere, ...cant.filter((p) => !checkedIn.has(p.id))].sort(byName);

  return (
    <section className="flex flex-col gap-2">
      <h2 className="label">Who was there</h2>
      <Faces label="There" people={there} />
      {waiting.length > 0 &&
        (canMark ? (
          <div className="flex flex-col gap-1.5">
            <p className="font-semibold">Said they&apos;d come, not checked in ({waiting.length})</p>
            <ul className="flex flex-col gap-1.5">
              {waiting.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <Avatar name={p.realName} url={p.avatar} size={28} />
                    <span className="text-sm">{p.name}</span>
                  </span>
                  {p.id !== meId && (
                    <ActionButton
                      action={checkIn.bind(null, eventId, p.id, true)}
                      label="They were there"
                      pendingLabel="Saving…"
                    />
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <PeopleLine
            label={open ? "Said they'd come, not checked in yet" : "Said they'd come, didn't check in"}
            names={waiting.map((p) => p.name)}
          />
        ))}
      {couldnt.length > 0 && <PeopleLine label="Couldn't make it" names={couldnt.map((p) => p.name)} />}
    </section>
  );
}

function PeopleLine({ label, names, empty = "nobody yet" }: { label: string; names: string[]; empty?: string }) {
  return (
    <p>
      <span className="font-semibold">
        {label} ({names.length}):
      </span>{" "}
      {names.length ? names.join(", ") : <span className="text-muted">{empty}</span>}
    </p>
  );
}

/**
 * For the person who made the event: who has opened it, and when they last
 * did. Folded away; the unread dots keep only the latest visit, from Dec 4.
 */
function SeenBy({
  viewers,
  nameOf,
  now,
}: {
  viewers: Viewer[];
  nameOf: Map<string, string>;
  now: Date;
}) {
  const rows = viewers.filter((v) => nameOf.has(v.member_id));
  return (
    <details className="rounded-md border border-line bg-card px-3 py-2">
      <summary className="cursor-pointer font-semibold">Who&apos;s seen it ({rows.length})</summary>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Nobody has opened it yet.</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-1 text-sm">
          {rows.map((v) => (
            <li key={v.member_id} className="flex justify-between gap-3">
              <span className="min-w-0 truncate">{nameOf.get(v.member_id)}</span>
              <span className="shrink-0 text-muted">
                {formatDay(v.seen_at, now)} · {formatTime(v.seen_at)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-xs text-muted">Only you can see this, because you made the event. It shows the last time each person opened it.</p>
    </details>
  );
}
