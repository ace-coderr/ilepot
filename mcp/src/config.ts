/**
 * Server settings from three optional environment variables. Nothing else in
 * the environment is read: no API key is needed, and none is looked for.
 *
 *   ILEPOT_DATA_DIR       a local data folder holding live/ and history/ (like the repo's data/)
 *   ILEPOT_DATA_URL       an https data folder of a deployment (default: the deployed site)
 *   ILEPOT_MAX_AGE_HOURS  refuse snapshots older than this (default 48)
 */
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SNAPSHOT_URL } from './net';
import type { SnapshotSource } from './snapshot';

export const DEFAULT_MAX_AGE_HOURS = 48;
const MAX_AGE_LIMIT = 24 * 365 * 10;

export interface ServerConfig {
  source: SnapshotSource;
  maxAgeHours: number;
  /** Host of the snapshot when it is fetched (added to the fetch allowlist), else null. */
  snapshotHost: string | null;
}

export function readConfig(env: Readonly<Record<string, string | undefined>>, repoRoot: string): ServerConfig {
  const ageRaw = env.ILEPOT_MAX_AGE_HOURS?.trim();
  const maxAgeHours = ageRaw ? Number(ageRaw) : DEFAULT_MAX_AGE_HOURS;
  if (!(Number.isFinite(maxAgeHours) && maxAgeHours >= 1 && maxAgeHours <= MAX_AGE_LIMIT)) {
    throw new Error(`ILEPOT_MAX_AGE_HOURS must be a number of hours from 1 to ${MAX_AGE_LIMIT}.`);
  }

  const dir = env.ILEPOT_DATA_DIR?.trim();
  if (dir) {
    const path = resolve(dir);
    if (!existsSync(join(path, 'live', 'manifest.json'))) throw new Error('ILEPOT_DATA_DIR has no live/manifest.json.');
    return { source: { kind: 'dir', path, label: 'local folder (ILEPOT_DATA_DIR)' }, maxAgeHours, snapshotHost: null };
  }

  const urlRaw = env.ILEPOT_DATA_URL?.trim();
  if (urlRaw) {
    let u: URL;
    try {
      u = new URL(urlRaw.endsWith('/') ? urlRaw : `${urlRaw}/`);
    } catch {
      throw new Error('ILEPOT_DATA_URL is not a URL.');
    }
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) {
      throw new Error('ILEPOT_DATA_URL must be a plain https URL (no credentials, query or fragment).');
    }
    return { source: { kind: 'url', base: u.href }, maxAgeHours, snapshotHost: u.host };
  }

  const local = join(repoRoot, 'data');
  if (existsSync(join(local, 'live', 'manifest.json'))) {
    return { source: { kind: 'dir', path: local, label: 'local folder data/ (from npm run fetch:live)' }, maxAgeHours, snapshotHost: null };
  }
  return { source: { kind: 'url', base: SNAPSHOT_URL }, maxAgeHours, snapshotHost: new URL(SNAPSHOT_URL).host };
}
