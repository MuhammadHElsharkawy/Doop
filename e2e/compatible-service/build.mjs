import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'esbuild';

const version = '1.2.0';
const root = resolve('dist/doop-compatible', version);
const sha = (bytes, encoding = 'hex') =>
  createHash('sha256').update(bytes).digest(encoding);
const [built, template, css] = await Promise.all([
  build({
    entryPoints: ['e2e/compatible-service/entry.ts'],
    bundle: true,
    write: false,
    platform: 'browser',
    target: 'es2022',
    minify: true,
    metafile: true,
  }),
  readFile('e2e/compatible-service/index.html', 'utf8'),
  readFile('e2e/pinned-fallback/style.css'),
]);
const denied =
  /(?:@angular\/|workspace-database[.]ts|native-workspace[.]ts|workspace[.]repository[.]ts|legacy-conversion[.]ts)/;
for (const [file, info] of Object.entries(
  Object.values(built.metafile.outputs)[0].inputs,
)) {
  if (info.bytesInOutput && denied.test(file.replaceAll('\\', '/')))
    throw new Error('Unexpected service startup or migration code: ' + file);
}
const script = Buffer.from(built.outputFiles[0].contents);
const marker = 'doop-h8b-portable-2';
const buildId = sha(
  JSON.stringify([version, marker, sha(script), sha(css), sha(template)]),
);
const jsName = 'service-' + sha(script).slice(0, 16) + '.js';
const cssName = 'service-' + sha(css).slice(0, 16) + '.css';
const html = Buffer.from(
  template
    .replace(
      '__VERSION__',
      'Restricted service ' + version + ' · ' + buildId.slice(0, 12),
    )
    .replace('__CSS__', cssName)
    .replace('__JS__', jsName)
    .replace('__CSS_SRI__', 'sha256-' + sha(css, 'base64'))
    .replace('__JS_SRI__', 'sha256-' + sha(script, 'base64')),
);
const files = { 'index.html': html, [jsName]: script, [cssName]: css };
const manifest = {
  artifactVersion: version,
  buildId,
  workspace: { version: 6, marker },
  backup: 3,
  edition: 'restricted-service',
  assets: Object.fromEntries(
    Object.entries(files).map(([name, bytes]) => [
      name,
      { bytes: bytes.length, sha256: sha(bytes) },
    ]),
  ),
};
const dir = resolve(root, buildId);
await mkdir(dir, { recursive: true });
const encoded = JSON.stringify(manifest, null, 2) + '\n';
await Promise.all([
  ...Object.entries(files).map(([name, bytes]) =>
    writeFile(resolve(dir, name), bytes),
  ),
  writeFile(resolve(dir, 'manifest.json'), encoded),
  writeFile(resolve(root, 'manifest.json'), encoded),
]);
globalThis.console.log(encoded.trim());
