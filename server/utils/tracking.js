import crypto from 'node:crypto';

// Ambiguous characters (0/O, 1/I/L) are excluded so codes can be read aloud.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Create a code such as KN7F2M9QX (10 characters). */
export function generateTrackingCode() {
  let body = '';
  for (let i = 0; i < 8; i += 1) {
    body += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
  }
  return `KN${body}`;
}

/** Normalise user input before lookup: trim, uppercase and strip spaces. */
export function normaliseTrackingCode(value) {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
}
