import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

/**
 * Builds the MCP server into one ESM file, mcp/dist/server.js, for Node 20+.
 * It reuses the site's modules from src/ (engine, data schemas, scenario,
 * verifier); npm packages stay external and load from node_modules. This
 * build is separate from the website's: nothing here enters the site bundle.
 */
export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  publicDir: false,
  logLevel: 'warn',
  build: {
    ssr: 'mcp/src/main.ts',
    outDir: 'mcp/dist',
    emptyOutDir: true,
    target: 'node20',
    minify: false,
    sourcemap: false,
    copyPublicDir: false,
    rolldownOptions: { output: { entryFileNames: 'server.js', format: 'es' } },
  },
});
