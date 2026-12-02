// Convert the gallery's IFC samples to That Open Fragments (.frag) with the same IfcImporter
// (@thatopen/fragments 3.3.7 + web-ifc 0.0.77) the browser uses, so gallery models open
// without converting on every visit. The measured facts (schema, elements, storeys, classes,
// conversion time) are written back to src/content/sampleData.json.
//
//   systemd-run --user --scope -p MemoryMax=6G -p CPUQuota=300% node scripts/build-samples.mjs [--only id]
//
// Sources: public/samples/ifc/<id>.ifc when the sample's downloadUrl is local (files ≤ 10 MB are
// kept in the repo); otherwise downloaded from the pinned originalUrl and not kept. Every
// source must match the sha256 recorded when its licence was checked.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { IfcImporter, SingleThreadedFragmentsModel } from '@thatopen/fragments';

const KEEP_SOURCE_BYTES = 10 * 1024 * 1024;
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MANIFEST = path.join(ROOT, 'src/content/sampleData.json');
const wasmDir = path.dirname(createRequire(import.meta.url).resolve('web-ifc')) + '/';

const samples = JSON.parse(await readFile(MANIFEST, 'utf8'));
await mkdir(path.join(ROOT, 'public/samples/ifc'), { recursive: true });

async function sourceBytes(sample) {
  const local = sample.downloadUrl.startsWith('/') ? path.join(ROOT, 'public', sample.downloadUrl) : null;
  if (local) {
    try {
      return new Uint8Array(await readFile(local));
    } catch {
      // not checked out yet: fetch it below
    }
  }
  const res = await fetch(sample.originalUrl);
  if (!res.ok) throw new Error(`${sample.id}: HTTP ${res.status} for ${sample.originalUrl}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (local && bytes.byteLength <= KEEP_SOURCE_BYTES) await writeFile(local, bytes);
  return bytes;
}

const report = [];
for (const sample of samples) {
  if (only && sample.id !== only) continue;
  const bytes = await sourceBytes(sample);
  const sha = createHash('sha256').update(bytes).digest('hex');
  if (sha !== sample.sha256) throw new Error(`${sample.id}: source bytes differ from the licence-checked revision (${sha})`);
  const schema = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 65536)))?.[1]?.toUpperCase();
  if (!schema) throw new Error(`${sample.id}: no FILE_SCHEMA in the header`);

  const importer = new IfcImporter();
  importer.wasm = { absolute: true, path: wasmDir };
  const t0 = performance.now();
  const frag = await importer.process({ bytes });
  const conversionMs = Math.round(performance.now() - t0);
  if (!frag.byteLength) throw new Error(`${sample.id}: empty fragments output`);
  await writeFile(path.join(ROOT, `public/samples/${sample.id}.frag`), frag);

  // facts from the converted model: what survived conversion is what the viewer shows
  const model = new SingleThreadedFragmentsModel(sample.id, frag);
  const withGeometry = new Set(model.getItemsWithGeometry());
  const byCategory = model.getItemsOfCategories([/.*/]);
  const classes = {};
  for (const [name, ids] of Object.entries(byCategory)) {
    const n = ids.filter((id) => withGeometry.has(id)).length;
    if (n) classes[name] = n;
  }
  const storeys = byCategory.IFCBUILDINGSTOREY?.length ?? 0;
  model.dispose();
  if (!withGeometry.size) throw new Error(`${sample.id}: no renderable elements`);

  Object.assign(sample, {
    sizeBytes: bytes.byteLength,
    schema,
    elementCount: withGeometry.size,
    storeys,
    categoriesCount: Object.keys(classes).length,
    conversionMs,
    fragmentBytes: frag.byteLength,
  });
  const row = { id: sample.id, schema, sourceBytes: bytes.byteLength, fragmentBytes: frag.byteLength, conversionMs, elementCount: withGeometry.size, storeys, classes };
  report.push(row);
  process.stdout.write(`${JSON.stringify(row)}\n`);
}

await writeFile(MANIFEST, `${JSON.stringify(samples, null, 2)}\n`);
if (!only) {
  await writeFile(
    path.join(ROOT, 'docs/sample-build-report.json'),
    `${JSON.stringify({ generatedAt: new Date().toISOString(), node: process.version, versions: { fragments: '3.3.7', webIfc: '0.0.77', three: '0.180.0' }, samples: report }, null, 2)}\n`,
  );
}
