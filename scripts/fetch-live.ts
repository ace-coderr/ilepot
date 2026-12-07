/**
 * Local development helper: downloads the public live snapshot that the
 * deployed site already serves (data/live/*.json) into data/live/, validating
 * each file against the same schemas the app uses. No API key is involved:
 * these files are public build output of the hourly snapshot job.
 *
 *   npm run fetch:live
 *
 * Set ILEPOT_LIVE_BASE to fetch from another deployment.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { z } from 'zod';
import { LIVE_FILES, manifestSchema, mintsFileSchema, poolsFileSchema, pricesFileSchema } from '../src/data/schemas';

const BASE = (process.env.ILEPOT_LIVE_BASE ?? 'https://ace-coderr.github.io/ilepot/data/').replace(/\/?$/, '/');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'data');

const files: Array<[string, z.ZodTypeAny]> = [
  [LIVE_FILES.prices, pricesFileSchema],
  [LIVE_FILES.mints, mintsFileSchema],
  [LIVE_FILES.pools, poolsFileSchema],
  [LIVE_FILES.manifest, manifestSchema],
];

async function main() {
  for (const [file, schema] of files) {
    const url = new URL(file, BASE);
    if (url.protocol !== 'https:') throw new Error(`refusing non-https source ${url.origin}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
    const parsed = schema.safeParse(await res.json());
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new Error(`${file}: invalid (${issue?.path.join('.')}: ${issue?.message})`);
    }
    const out = join(ROOT, file);
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, `${JSON.stringify(parsed.data, null, 2)}\n`);
    console.log(`ok  ${file}`);
  }
  console.log(`Live snapshot saved to data/live/ from ${new URL(BASE).origin}.`);
}

main().catch((e: Error) => {
  console.error(`fetch:live failed: ${e.message}`);
  process.exit(1);
});
