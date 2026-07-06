/** Node-backed mock of the expo-crypto surface VaultNote uses. */
import { createHash, randomBytes } from 'crypto';

export enum CryptoDigestAlgorithm {
  SHA256 = 'SHA-256',
}

export enum CryptoEncoding {
  HEX = 'hex',
}

export function getRandomBytes(byteCount: number): Uint8Array {
  return new Uint8Array(randomBytes(byteCount));
}

export async function digestStringAsync(
  _algorithm: CryptoDigestAlgorithm,
  data: string,
  _options?: { encoding: CryptoEncoding }
): Promise<string> {
  return createHash('sha256').update(data, 'utf8').digest('hex');
}
