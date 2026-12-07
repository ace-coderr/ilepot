import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const DATA_DIR = join(process.cwd(), 'data');

/** Every *.json under data/ (history + live), as posix paths relative to data/. */
function listDataFiles(): string[] {
  if (!existsSync(DATA_DIR)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (name.endsWith('.json')) out.push(relative(DATA_DIR, full).split(sep).join('/'));
    }
  };
  walk(DATA_DIR);
  return out;
}

/**
 * Serves data/ snapshots at <base>/data/* in dev and copies them into the
 * build output, so the static site reads exactly the files the snapshot job
 * validated. The snapshot JSON never contains the API key (scan-secrets
 * checks the built output for that).
 */
function snapshotData(): Plugin {
  return {
    name: 'ilepot-snapshot-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const base = server.config.base;
        const url = (req.url ?? '').split('?')[0] ?? '';
        const prefix = `${base}data/`;
        if (!url.startsWith(prefix)) return next();
        const rel = url.slice(prefix.length);
        if (!listDataFiles().includes(rel)) {
          res.statusCode = 404;
          res.end('not found');
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.end(readFileSync(join(DATA_DIR, rel)));
      });
    },
    generateBundle() {
      for (const rel of listDataFiles()) {
        this.emitFile({ type: 'asset', fileName: `data/${rel}`, source: readFileSync(join(DATA_DIR, rel)) });
      }
    },
  };
}

export default defineConfig({
  base: '/ilepot/',
  plugins: [react(), snapshotData()],
  build: {
    sourcemap: false,
    rolldownOptions: {
      output: {
        // Long-lived vendor chunks: they change only when dependencies do, so
        // repeat visits re-download just the small app chunk. Route pages and
        // heavy visuals are lazy-loaded separately.
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'router', test: /node_modules[\\/]react-router[\\/]/, priority: 20 },
            { name: 'motion', test: /node_modules[\\/](motion|motion-dom|motion-utils|framer-motion)[\\/]/, priority: 20 },
            { name: 'zod', test: /node_modules[\\/]zod[\\/]/, priority: 20 },
          ],
        },
      },
    },
  },
});
