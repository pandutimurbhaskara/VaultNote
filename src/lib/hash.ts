import * as Crypto from 'expo-crypto';

/** sha256 hex digest of a UTF-8 string (note content_hash, model integrity). */
export function sha256(text: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, {
    encoding: Crypto.CryptoEncoding.HEX,
  });
}
