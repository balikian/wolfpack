// Check-ins, chefs and hosts, and points. Shared types; the loaders are in
// points-server.ts. The rules and the point values live in the database
// (the check_ins_and_points migration): points are worked out there, by
// the points_ledger view, from what people can see.

export type CheckIn = { member_id: string; attended: boolean };

export type CrewRole = "host" | "chef" | "sous_chef";

export type CrewEntry = { role: CrewRole; night: number; member_id: string };

export const CREW_ROLES: CrewRole[] = ["host", "chef", "sous_chef"];

export type LedgerRow = {
  member_id: string;
  /** Null only for a trip report that isn't about an event. */
  event_id: string | null;
  earned_at: string;
  /** A point_values key: "attend_hike", "chef", "no_show", ... */
  reason: string;
  /** Nights, riders or items; 1 otherwise. */
  times: number;
  points: number;
  /** Set on "trip_report" rows. */
  report_id: string | null;
};

export type PointValue = { key: string; points: number; label: string };

/** Point values run from -1000 to 1000 (point_values_points_check). */
export const POINTS_MAX = 1000;
