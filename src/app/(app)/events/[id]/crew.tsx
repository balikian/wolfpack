import { ActionButton } from "@/components/action-button";
import { Avatar } from "@/components/avatar";
import type { ChatPerson } from "@/lib/chat-types";
import type { CrewEntry, CrewRole } from "@/lib/points";
import { addDays, dayStartIso, formatDay, siteDay } from "@/lib/time";
import { addCrew, removeCrew } from "../attendance-actions";
import { CrewPicker } from "./crew-picker";

type Choice = { id: string; name: string };

/**
 * Who did the work, for points. Campouts: a chef and sous chefs for each
 * night. Parties and get-togethers: the hosts. The honor system: anyone
 * who can see the event names people or takes them off.
 */
export function Crew({
  eventId,
  type,
  nights,
  startsAt,
  crew,
  people,
  choices,
  editable,
  values,
  now,
}: {
  eventId: string;
  type: "kitchen" | "hosts";
  nights: number;
  startsAt: string;
  crew: CrewEntry[];
  people: Record<string, ChatPerson>;
  /** Everyone who can see the event, by name. */
  choices: Choice[];
  editable: boolean;
  /** Point values by key, for the hint. */
  values: Record<string, number>;
  now: Date;
}) {
  const of = (role: CrewRole, night: number) =>
    crew.filter((c) => c.role === role && c.night === night).map((c) => c.member_id);

  if (!editable && crew.length === 0) return null;

  if (type === "hosts") {
    const hosts = of("host", 1);
    return (
      <section id="crew" className="flex scroll-mt-20 flex-col gap-3">
        <h2 className="label">Hosts</h2>
        <p className="text-sm text-muted">
          Whose place is it at? Hosts get {values.host ?? 0} points.
        </p>
        <People eventId={eventId} role="host" night={1} ids={hosts} people={people} editable={editable} />
        {editable && (
          <CrewPicker
            action={addCrew.bind(null, eventId, "host", 1)}
            choices={choices.filter((c) => !hosts.includes(c.id))}
            label="Add a host"
            buttonLabel="Add host"
          />
        )}
      </section>
    );
  }

  const firstDay = siteDay(new Date(startsAt));
  return (
    <section id="crew" className="flex scroll-mt-20 flex-col gap-3">
      <h2 className="label">Kitchen</h2>
      <p className="text-sm text-muted">
        Who&apos;s cooking each night. The chef gets {values.chef ?? 0} points a night, sous chefs{" "}
        {values.sous_chef ?? 0}.
      </p>
      <ul className="flex flex-col gap-3">
        {Array.from({ length: nights }, (_, i) => i + 1).map((night) => {
          const chef = of("chef", night);
          const sous = of("sous_chef", night);
          const inKitchen = [...chef, ...sous];
          const day = formatDay(dayStartIso(addDays(firstDay, night - 1)), now);
          return (
            <li key={night} className="flex flex-col gap-3 rounded-md border border-line bg-card p-3">
              <p className="font-semibold">
                {nights > 1 ? `Night ${night} · ` : ""}
                {day}
              </p>
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-semibold text-muted">Chef</p>
                {chef.length > 0 ? (
                  <People eventId={eventId} role="chef" night={night} ids={chef} people={people} editable={editable} />
                ) : (
                  !editable && <p className="text-sm text-muted">Nobody said</p>
                )}
                {editable && chef.length === 0 && (
                  <CrewPicker
                    action={addCrew.bind(null, eventId, "chef", night)}
                    choices={choices.filter((c) => !inKitchen.includes(c.id))}
                    label={`Chef for night ${night}`}
                    buttonLabel="Set chef"
                  />
                )}
              </div>
              <div className="flex flex-col gap-1.5">
                <p className="text-sm font-semibold text-muted">Sous chefs</p>
                {sous.length > 0 ? (
                  <People eventId={eventId} role="sous_chef" night={night} ids={sous} people={people} editable={editable} />
                ) : (
                  !editable && <p className="text-sm text-muted">Nobody said</p>
                )}
                {editable && (
                  <CrewPicker
                    action={addCrew.bind(null, eventId, "sous_chef", night)}
                    choices={choices.filter((c) => !inKitchen.includes(c.id))}
                    label={`Sous chef for night ${night}`}
                    buttonLabel="Add"
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function People({
  eventId,
  role,
  night,
  ids,
  people,
  editable,
}: {
  eventId: string;
  role: CrewRole;
  night: number;
  ids: string[];
  people: Record<string, ChatPerson>;
  editable: boolean;
}) {
  if (ids.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5">
      {ids.map((id) => {
        const p = people[id];
        return (
          <li key={id} className="flex items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2">
              <Avatar name={p?.realName ?? "?"} url={p?.avatar ?? null} size={28} />
              <span className="text-sm">{p?.name ?? "Someone"}</span>
            </span>
            {editable && (
              <ActionButton
                action={removeCrew.bind(null, eventId, role, night, id)}
                label="Take off"
                pendingLabel="Saving…"
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
