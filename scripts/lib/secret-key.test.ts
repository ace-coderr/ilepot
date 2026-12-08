import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { base58Encode } from '../../src/lib/solana-core';
import { hasBase58SecretKey, isSolanaSecretKey } from './secret-key';

/** A fresh in-memory keypair in Solana's 64-byte layout (seed, then public key). Never written anywhere. */
function freshSecretKey(): Uint8Array {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return new Uint8Array([...seed, ...pub]);
}

// A public devnet transaction signature from docs/devnet-proof.md.
const SIGNATURE = '41H55nJu6nHrhywemeCWKK8Se9S1d5YLsQeA9PajXfxefRJxTVV4kupCVmG964iYB45BSxzMr8bk62rk8ZhFFTDQ';

describe('base58 Solana secret keys', () => {
  it('finds a real secret key, bare, quoted or inside a URL path', () => {
    const key = base58Encode(freshSecretKey());
    expect(isSolanaSecretKey(freshSecretKey())).toBe(true);
    expect(hasBase58SecretKey(key)).toBe(true);
    expect(hasBase58SecretKey(`const secret = '${key}';`)).toBe(true);
    expect(hasBase58SecretKey(`https://example.org/x/${key}`)).toBe(true);
    expect(hasBase58SecretKey(`"secretKey": "${key}", "other": 1`)).toBe(true);
  });

  it('does not take a transaction signature or random 64 bytes for a key', () => {
    expect(hasBase58SecretKey(`"signature": "${SIGNATURE}",`)).toBe(false);
    for (let i = 0; i < 20; i++) expect(hasBase58SecretKey(base58Encode(randomBytes(64)))).toBe(false);
  });

  it('a key with one changed byte is no longer a key', () => {
    const k = freshSecretKey();
    k[40] = k[40]! ^ 1;
    expect(isSolanaSecretKey(k)).toBe(false);
  });

  it('the recorded devnet fixture holds signatures, not keys', () => {
    const text = readFileSync(new URL('../../mcp/test/fixture/devnet-e2e-pot.json', import.meta.url), 'utf8');
    expect(text.split('\n').filter(hasBase58SecretKey)).toEqual([]);
  });
});
