/**
 * Copy the runtime assets the viewer loads itself into public/engine/, so they are served
 * from this app (never a third-party CDN): the That Open Fragments worker and web-ifc's WASM.
 * Runs on `npm install` (postinstall). The versions are pinned in package.json.
 */
import { copyFile, mkdir } from 'node:fs/promises';

const OUT = 'public/engine';
const FILES = [
  ['node_modules/@thatopen/fragments/dist/Worker/worker.mjs', 'fragments-worker.mjs'],
  ['node_modules/web-ifc/web-ifc.wasm', 'web-ifc.wasm'],
];

await mkdir(OUT, { recursive: true });
for (const [from, to] of FILES) await copyFile(from, `${OUT}/${to}`);
