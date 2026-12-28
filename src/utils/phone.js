/** Keep the digits from a phone number without changing their length. */
export function stripPhoneFormatting(value) {
  return String(value ?? '').replace(/\D/g, '');
}

/** Validate before removing formatting so letters or extra digits cannot become valid. */
export function isValidPhoneNumber(value) {
  const raw = String(value ?? '').trim()
  if (!/^\+?[\d () .-]+$/.test(raw)) return false
  const digits = stripPhoneFormatting(raw)
  return (/^\d{10}$/.test(digits) && !raw.startsWith('+')) || /^1\d{10}$/.test(digits)
}

export function toE164USPhoneNumber(value) {
  const digits = stripPhoneFormatting(value)
  return `+${digits.length === 11 ? digits : `1${digits}`}`
}

export function isValidInternationalPhone(value) {
  const raw = String(value ?? '').trim()
  if (!/^\+?[\d () .-]+$/.test(raw)) return false
  const digits = stripPhoneFormatting(raw)
  return /^\d{7,15}$/.test(digits) && (!raw.startsWith('+') || /^[1-9]/.test(digits))
}

/**
 * Format partial input and pasted values as 123-456-7890 while typing.
 * Strips a leading US country code (+1 / 1) when present.
 */
export function formatNumber(value) {
  const raw = String(value ?? '');
  const rawDigits = stripPhoneFormatting(raw);
  // Keep invalid pasted values visible so validation can explain the problem.
  if (raw && (!/^\+?[\d () .-]*$/.test(raw.trim()) ||
    (raw.trimStart().startsWith('+') && !raw.trimStart().startsWith('+1')) ||
    rawDigits.length > (rawDigits.startsWith('1') ? 11 : 10))) return raw;
  const includesCountryCode =
    raw.trimStart().startsWith('+1') ||
    (rawDigits.length === 11 && rawDigits.startsWith('1'));
  const digits = includesCountryCode ? rawDigits.slice(1) : rawDigits;

  if (digits.length <= 3) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 3)}-${digits.slice(3)}`;

  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/** True when `next` is `before` with exactly one digit put in somewhere. */
function isOneDigitAdded(next, before) {
  if (next.length !== before.length + 1) return false;
  let same = 0;
  while (same < before.length && next[same] === before[same]) same += 1;
  return next.slice(same + 1) === before.slice(same);
}

/**
 * Format a phone field while the user types. A number is full at ten digits,
 * so one more typed digit is ignored: 123-456-7890 stays 123-456-7890.
 * Numbers that start with + (other countries) keep their own length, and a
 * pasted number still goes through formatNumber so validation can explain it.
 */
export function formatNumberInput(value, previous = '') {
  const raw = String(value ?? '');
  const before = String(previous ?? '');
  if (raw.trimStart().startsWith('+') || before.trimStart().startsWith('+')) return formatNumber(raw);
  const beforeDigits = stripPhoneFormatting(before);
  if (beforeDigits.length >= 10 && isOneDigitAdded(stripPhoneFormatting(raw), beforeDigits)) return before;
  return formatNumber(raw);
}

/** @deprecated Prefer formatNumber — kept for older call sites. */
export const formatUSPhoneNumber = formatNumber;

/** Validate the raw digits after removing display formatting. */
export const usPhoneRegex = /^\d{10}$/;
