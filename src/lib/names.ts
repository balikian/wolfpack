// How people's names appear. Everyone has a real name (members.display_name)
// and may have a pack name (members.pack_name), shown together as
// "Scott Balikian (Air Wolf)". Shared by the server and the browser.

export const PACK_NAME_MAX = 40;

export const PACK_NAME_TAKEN = "Someone in the pack already has that pack name. Try another.";

export type Named = { display_name: string; pack_name?: string | null };

/** "Scott Balikian (Air Wolf)", or just the real name until there's a pack name. */
export function fullName(m: Named): string {
  return m.pack_name ? `${m.display_name} (${m.pack_name})` : m.display_name;
}

/** For "Hey ___,": the pack name if there is one, else the first name. */
export function greetingName(m: Named): string {
  return m.pack_name || m.display_name.split(" ")[0];
}

/** A pack name as typed, tidied (single spaces, no spaces at the ends). Null for none. */
export function tidyPackName(value: unknown): string | null {
  const v = String(value ?? "").trim().replace(/\s+/g, " ");
  return v || null;
}
