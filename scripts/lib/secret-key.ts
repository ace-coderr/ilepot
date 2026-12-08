/**
 * Exact test for a Solana secret key written in base58.
 *
 * A Solana secret key is 64 bytes: a 32-byte ed25519 seed followed by the
 * public key derived from it. Transaction signatures are also 64 bytes, so a
 * length test alone cannot tell them apart; this one derives the public key
 * from the first half and compares it with the second. A real key always
 * passes, a signature or random data never does (short of a 2^-256 chance).
 */
import { createPrivateKey, createPublicKey } from 'node:crypto';
import { base58Decode } from '../../src/lib/solana-core';

/** DER prefix of a PKCS#8 ed25519 private key; the 32-byte seed follows it. */
const PKCS8_ED25519 = Buffer.from('302e020100300506032b657004220420', 'hex');

export function isSolanaSecretKey(bytes: Uint8Array): boolean {
  if (bytes.length !== 64) return false;
  const priv = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, bytes.subarray(0, 32)]), format: 'der', type: 'pkcs8' });
  const spki = createPublicKey(priv).export({ format: 'der', type: 'spki' });
  return Buffer.from(spki.subarray(-32)).equals(Buffer.from(bytes.subarray(32)));
}

/** Every run of 86–88 base58 characters, wherever it sits (a URL path included). */
const BASE58_RUN = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{86,88}(?![1-9A-HJ-NP-Za-km-z])/g;

/** True when the line holds a base58 Solana secret key. */
export function hasBase58SecretKey(line: string): boolean {
  for (const m of line.matchAll(BASE58_RUN)) {
    const bytes = base58Decode(m[0]);
    if (bytes && isSolanaSecretKey(bytes)) return true;
  }
  return false;
}
