// Profile photos. The file is <member id>/<uuid>-avatar.jpg in the private
// photos bucket (members.avatar_path); pages show it through /avatars/<member
// id>/<uuid>, which checks the visitor is in the pack (src/app/avatars). A
// new photo always gets a new uuid, so browsers can keep each one for good.
// Shared by the server and the browser.

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const AVATAR_PATH = new RegExp(`^(${UUID})/(${UUID})-avatar\\.jpg$`);

/** Pixels on each side of the saved square. */
export const AVATAR_SIZE = 512;

/** The storage path for a new profile photo of this member. */
export function newAvatarPath(memberId: string): string {
  return `${memberId}/${crypto.randomUUID()}-avatar.jpg`;
}

/** Whether a storage path is one of this member's profile photos. */
export function isOwnAvatarPath(path: string, memberId: string): boolean {
  const m = AVATAR_PATH.exec(path);
  return Boolean(m && m[1] === memberId);
}

/** The page link for a stored profile photo, or null for none. */
export function avatarUrl(path: string | null | undefined): string | null {
  const m = path ? AVATAR_PATH.exec(path) : null;
  return m ? `/avatars/${m[1]}/${m[2]}` : null;
}

/** The storage path behind an /avatars/<member>/<photo> link, or null if it isn't one. */
export function avatarPathFor(member: string, photo: string): string | null {
  const path = `${member}/${photo}-avatar.jpg`;
  return AVATAR_PATH.test(path) ? path : null;
}

/** Member id → photo link, for the people on a page. */
export function avatarMap(members: { id: string; avatar_path?: string | null }[]): Record<string, string | null> {
  return Object.fromEntries(members.map((m) => [m.id, avatarUrl(m.avatar_path)]));
}
