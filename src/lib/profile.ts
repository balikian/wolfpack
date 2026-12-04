// Profile fields: checks shared by the profile form and the members list.
// The database enforces the same rules (members_phone_format,
// members_pack_name_valid).

import { PACK_NAME_MAX, tidyPackName } from "./names";

export const NAME_MAX = 60;

export const PHONE_ERROR =
  "That phone number doesn't look right. Use a 10-digit US number, like 206 555 0123, or start with + and the country code.";

// A US number: area code and exchange can't start with 0 or 1.
const US = /^1?([2-9]\d{2})([2-9]\d{2})(\d{4})$/;

/**
 * A phone as typed, in the style it's stored: US numbers as (206) 555-0123,
 * others as typed starting with + and the country code (7 to 15 digits).
 * Null if it isn't a valid number.
 */
export function normalizePhone(value: string): string | null {
  const typed = value.trim().replace(/\s+/g, " ");
  if (typed.length > 25 || !/^\+?[0-9 ().-]+$/.test(typed)) return null;
  const digits = typed.replace(/\D/g, "");
  const international = typed.startsWith("+");

  // +1 is the US and Canada; without a +, a number must be one of those.
  if (!international || digits.startsWith("1")) {
    const us = US.exec(digits);
    if (!us || (international && digits.length !== 11)) return null;
    return `(${us[1]}) ${us[2]}-${us[3]}`;
  }
  return digits.length >= 7 && digits.length <= 15 ? typed : null;
}

/** A tel:/sms: target from a stored phone, with its country code. */
export function phoneTarget(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  return phone.trim().startsWith("+") ? `+${digits}` : `+1${digits}`;
}

export type ProfileFields = { display_name: string; pack_name: string | null; phone: string | null };

export function parseProfile(formData: FormData): ({ ok: true } & ProfileFields) | { ok: false; error: string } {
  const display_name = String(formData.get("display_name") ?? "").trim().replace(/\s+/g, " ");
  if (display_name.length < 1 || display_name.length > NAME_MAX) {
    return { ok: false, error: `Use a real name of up to ${NAME_MAX} characters.` };
  }
  const pack_name = tidyPackName(formData.get("pack_name"));
  if (pack_name && pack_name.length > PACK_NAME_MAX) {
    return { ok: false, error: `Keep your pack name to ${PACK_NAME_MAX} characters.` };
  }
  const typed = String(formData.get("phone") ?? "").trim();
  if (!typed) return { ok: true, display_name, pack_name, phone: null };
  const phone = normalizePhone(typed);
  if (!phone) return { ok: false, error: PHONE_ERROR };
  return { ok: true, display_name, pack_name, phone };
}
