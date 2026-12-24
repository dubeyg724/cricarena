/**
 * Phone normalization helpers shared across auth, player registration, and UI.
 * Matches public.normalize_phone(text) in PostgreSQL.
 */

export function normalizePhoneNumber(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;

  // Preserve 10-digit Indian mobile numbers in E.164 format (+91XXXXXXXXXX)
  // so "9820000001", "919820000001", and "+91 98200 00001" resolve identically.
  if (digits.length === 10) {
    return `+91${digits}`;
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return `+91${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith("91")) {
    return `+${digits}`;
  }

  return `+${digits}`;
}

export function isValidPhoneNumber(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return true;
  if (digits.length === 11 && digits.startsWith("0")) return true;
  return digits.length >= 10 && digits.length <= 15;
}

export function normalizeOptionalEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

export function buildPhoneAuthEmail(normalizedPhone: string): string {
  const digits = normalizedPhone.replace(/\D/g, "");
  return `phone.${digits}@players.cricarena.local`;
}

export function isSyntheticAuthEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.toLowerCase().endsWith("@players.cricarena.local");
}

const PLAYER_CODE_REGEX = /^CRIC-\d+$/i;

export function isPlayerCode(raw: string | null | undefined): boolean {
  if (!raw) return false;
  return PLAYER_CODE_REGEX.test(raw.trim());
}

export function normalizePlayerCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function buildPlayerCodeAuthEmail(playerCode: string): string {
  return `player.${playerCode.trim().toLowerCase()}@players.cricarena.local`;
}
