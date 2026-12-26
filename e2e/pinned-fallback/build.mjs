import { build } from 'esbuild';
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { argv } from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
export const artifactVersion = '1.1.0';
const expectedSchema =
  'c4de065b4bda7feb2f2093484be27048914e3f2a317ede002a5610ef79505e0d';
const sha256 = (data, encoding = 'hex') =>
  createHash('sha256').update(data).digest(encoding);
const sri = (data) => 'sha256-' + sha256(data, 'base64');

export async function buildFallback(
  directory = resolve('dist/doop-fallback', artifactVersion),
  release = { version: artifactVersion, label: 'Doop Recovery' },
) {
  const [{ outputFiles, metafile }, schemaBuild, template, css] =
    await Promise.all([
      build({
        bundle: true,
        write: false,
        entryPoints: [join(root, 'entry.ts')],
        target: 'es2022',
        platform: 'browser',
        minify: true,
        metafile: true,
        legalComments: 'inline',
      }),
      build({
        stdin: {
          resolveDir: root,
          contents: "export { schema } from '../portable-v3/candidate-layout';",
        },
        bundle: true,
        write: false,
        format: 'esm',
        platform: 'node',
      }),
      readFile(join(root, 'index.html'), 'utf8'),
      readFile(join(root, 'style.css'), 'utf8'),
    ]);
  const { schema } = await import(
    'data:text/javascript;base64,' +
      Buffer.from(schemaBuild.outputFiles[0].contents).toString('base64')
  );
  if (sha256(JSON.stringify(schema)) !== expectedSchema)
    throw new Error('Pinned candidate schema changed');
  const denied =
    /(?:native-workspace|workspace-database|workspace\.repository|legacy-conversion|\/stage|\/main|app\.config)\.ts$/;
  if (
    Object.entries(Object.values(metafile.outputs)[0].inputs).some(
      ([name, contribution]) =>
        contribution.bytesInOutput > 0 &&
        (denied.test(name.replaceAll('\\', '/')) || name.includes('@angular/')),
    )
  )
    throw new Error(
      'Fallback bundle includes an application writer or startup module',
    );
  const js = outputFiles[0].contents;
  const buildId = sha256(
    JSON.stringify([
      release.version,
      ...(release.label === 'Doop Recovery' ? [] : [release.label]),
      expectedSchema,
      sha256(js),
      sha256(css),
      sha256(template),
    ]),
  );
  const jsName = 'recovery-' + sha256(js).slice(0, 16) + '.js';
  const cssName = 'recovery-' + sha256(css).slice(0, 16) + '.css';
  const html = template
    .replace('__JS__', jsName)
    .replace('__CSS__', cssName)
    .replace('__JS_SRI__', sri(js))
    .replace('__CSS_SRI__', sri(css))
    .replace(
      '__RELEASE__',
      release.label + ' ' + release.version + ' · ' + buildId.slice(0, 12),
    );
  const files = { 'index.html': html, [jsName]: js, [cssName]: css };
  const manifest = {
    artifactVersion: release.version,
    buildId,
    workspace: {
      version: schema.version,
      marker: schema.marker,
      schemaSha256: expectedSchema,
    },
    backup: { format: 'doop-backup', version: 3 },
    originPolicy: 'loopback same-origin qualification only',
    assets: Object.fromEntries(
      Object.entries(files).map(([name, bytes]) => [
        name,
        { sha256: sha256(bytes), bytes: Buffer.byteLength(bytes) },
      ]),
    ),
  };
  const releaseDirectory = join(directory, buildId);
  await mkdir(releaseDirectory, { recursive: true });
  await Promise.all(
    Object.entries({
      ...files,
      'manifest.json': JSON.stringify(manifest, null, 2) + '\n',
    }).map(([name, content]) =>
      writeFile(join(releaseDirectory, name), content),
    ),
  );
  await writeFile(
    join(directory, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );
  return manifest;
}

if (argv[1] && pathToFileURL(resolve(argv[1])).href === import.meta.url)
  globalThis.console.log(JSON.stringify(await buildFallback(), null, 2));
