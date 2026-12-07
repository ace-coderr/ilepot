import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { woffCodepoints } from './woff';

/**
 * The UI self-hosts Inter Tight (text) and IBM Plex Mono (figures). Both are
 * loaded as latin + latin-ext subsets (see src/styles/fonts.ts). This proves
 * the glyphs IléPot depends on exist in those files, so the browser never
 * falls back to a system font for "₦" or "é". JetBrains Mono was rejected
 * because none of its subsets contains "₦".
 */
const FONTS = [
  { pkg: 'inter-tight', weights: [400, 500, 600] },
  { pkg: 'ibm-plex-mono', weights: [400, 500] },
];
const REQUIRED = { '₦ (U+20A6)': 0x20a6, 'é (U+00E9)': 0xe9, 'É (U+00C9)': 0xc9 };

describe('self-hosted fonts cover required glyphs', () => {
  for (const { pkg, weights } of FONTS) {
    for (const w of weights) {
      it(`${pkg} ${w}`, () => {
        const covered = new Set<number>();
        for (const subset of ['latin', 'latin-ext']) {
          const file = join(process.cwd(), 'node_modules', '@fontsource', pkg, 'files', `${pkg}-${subset}-${w}-normal.woff`);
          woffCodepoints(readFileSync(file)).forEach((c) => covered.add(c));
        }
        for (const [label, cp] of Object.entries(REQUIRED)) expect(covered.has(cp), label).toBe(true);
      });
    }
  }
});
