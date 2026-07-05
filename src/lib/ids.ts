/**
 * UUIDv7 generator backed by expo-crypto.
 *
 * The `uuid` npm package requires a global `crypto.getRandomValues`, which
 * Hermes does not provide ("Property 'crypto' doesn't exist"). expo-crypto is
 * already a native dependency (sha256 hashing), so ids come from it instead.
 */
import { getRandomBytes } from 'expo-crypto';

const HEX: string[] = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

export function uuidv7(): string {
  const bytes = new Uint8Array(16);

  // 48-bit big-endian Unix timestamp in milliseconds.
  let ts = Date.now();
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ts & 0xff;
    ts = Math.floor(ts / 256);
  }

  const random = getRandomBytes(10);
  bytes[6] = 0x70 | (random[0] & 0x0f); // version 7
  bytes[7] = random[1];
  bytes[8] = 0x80 | (random[2] & 0x3f); // RFC 9562 variant
  for (let i = 0; i < 7; i++) {
    bytes[9 + i] = random[3 + i];
  }

  let hex = '';
  for (let i = 0; i < 16; i++) hex += HEX[bytes[i]];
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
