/**
 * Buffer for @solana/web3.js 1.x in the browser. Loaded only inside the lazy
 * Solana chunk, before anything that needs it.
 */
import { Buffer } from 'buffer';

const g = globalThis as unknown as { Buffer?: typeof Buffer; process?: { env: Record<string, string> } };
g.Buffer ??= Buffer;
g.process ??= { env: {} };
