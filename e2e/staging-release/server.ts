import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { build } from 'esbuild';

const candidate = '/candidate/h8f.1/';
const pins = {
  fallback: {
    root: 'dist/doop-fallback/1.1.0',
    manifest:
      '9ef5dd06d1e5df937e1b3597cadf0152162237809780f93510a60f95bba4123a',
  },
  rollback: {
    root: 'dist/doop-rollback/1.1.0-readonly',
    manifest:
      '2419c8fcd0cbca7db6ff6413e72899786c7fe2cdafdff5740290b76c273caa54',
  },
};
const sha = (bytes: Buffer, encoding: 'hex' | 'base64' = 'hex') =>
  createHash('sha256').update(bytes).digest(encoding);
const types = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript'],
  ['.json', 'application/json'],
  ['.css', 'text/css'],
  ['.svg', 'image/svg+xml'],
  ['.woff2', 'font/woff2'],
]);

async function pin(lane: string, release: { root: string; manifest?: string }) {
  const record = await readFile(resolve(release.root, 'manifest.json'));
  if (release.manifest && sha(record) !== release.manifest)
    throw new Error('Unqualified release manifest: ' + lane);
  const manifest = JSON.parse(record.toString()) as {
    buildId: string;
    assets: Record<string, { bytes: number; sha256: string }>;
  };
  if (!/^[a-f0-9]{64}$/.test(manifest.buildId))
    throw new Error('Invalid release identity');
  const index = '/' + lane + '/' + manifest.buildId + '/';
  const files = new Map<string, Buffer>();
  files.set(index + 'manifest.json', record);
  for (const [name, evidence] of Object.entries(manifest.assets)) {
    if (
      !/^(?:index[.]html|(?:service|recovery)-[a-f0-9]+[.](?:js|css))$/.test(
        name,
      )
    )
      throw new Error('Invalid release asset path');
    const bytes = await readFile(resolve(release.root, manifest.buildId, name));
    if (bytes.length !== evidence.bytes || sha(bytes) !== evidence.sha256)
      throw new Error('Pinned asset differs: ' + lane + '/' + name);
    files.set(index + name, bytes);
  }
  return { index, files };
}

async function bundle(entry: string) {
  const output = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    platform: 'browser',
    minify: true,
    target: 'es2022',
  });
  return Buffer.from(output.outputFiles[0].contents);
}

function shell(
  origin: string,
  body: string,
  script: string,
  integrity: string,
  styles: string,
) {
  return (
    '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="doop-h2c2d" content="' +
    origin +
    '"><title>Doop staging</title>' +
    '<link rel="stylesheet" href="' +
    styles +
    '">' +
    '<script defer src="' +
    script +
    '" integrity="sha256-' +
    integrity +
    '"></script></head><body>' +
    body +
    '</body></html>'
  );
}

export async function startStage(port = 0, compatible = false) {
  const service = compatible
    ? await pin('compatible', { root: 'dist/doop-compatible/1.2.0' })
    : undefined;
  const fixtures = compatible
    ? await bundle('e2e/compatible-service/fixture.ts')
    : undefined;
  const historicRoot = resolve('dist/h2c2d-history/compiled/browser');
  const [
    fallback,
    rollback,
    legacyHTML,
    preparedJs,
    candidateJs,
    css,
    preparedBody,
    candidateBody,
  ] = await Promise.all([
    pin('fallback', pins.fallback),
    pin('rollback', pins.rollback),
    readFile(resolve(historicRoot, 'index.html')),
    bundle('e2e/staging-release/prepared.ts'),
    bundle('e2e/staging-release/candidate.ts'),
    readFile('e2e/pinned-fallback/style.css'),
    readFile('e2e/staging-release/prepared.html', 'utf8'),
    readFile('e2e/staging-release/candidate.html', 'utf8'),
  ]);
  const paths = {
    prepared: '/__prepared',
    candidate,
    fallback: fallback.index,
    rollback: rollback.index,
    compatible: service?.index,
    historical: '/tasks',
  };
  const preparedAsset = '/prepared-' + sha(preparedJs).slice(0, 16) + '.js';
  const candidateAsset =
    candidate + 'app-' + sha(candidateJs).slice(0, 16) + '.js';
  const preparedIntegrity = sha(preparedJs, 'base64');
  const candidateIntegrity = sha(candidateJs, 'base64');
  const stageManifest = Buffer.from(
    JSON.stringify(
      {
        prepared: {
          stage: 'H8-F',
          version: 5,
          asset: preparedAsset,
          sha256: sha(preparedJs),
        },
        candidate: {
          stage: 'h8f.1',
          version: 6,
          asset: candidateAsset,
          sha256: sha(candidateJs),
        },
        recovery: pins,
        compatible: service?.index,
      },
      null,
      2,
    ),
  );
  let available = true;
  let origin = '';
  const server = createServer((req, res) => {
    const send = (
      status: number,
      body: string | Buffer,
      path: string,
      cache = 'no-store',
    ) =>
      res
        .writeHead(status, {
          'Content-Type': types.get(extname(path)) ?? 'text/plain',
          'Cache-Control': cache,
          'X-Content-Type-Options': 'nosniff',
        })
        .end(body);
    if (
      !req.url?.startsWith('/') ||
      req.headers.host !== new URL(origin).host ||
      req.method !== 'GET'
    ) {
      send(400, 'Invalid local staging request', 'error');
      return;
    }
    const { pathname } = new URL(req.url, origin);
    const immutable = 'public, max-age=31536000, immutable';
    if (pathname.startsWith(candidate) && !available) {
      send(
        503,
        'Candidate unavailable. Open pinned fallback or rollback.',
        'error',
      );
      return;
    }
    for (const artifact of [fallback, rollback, service]) {
      if (!artifact) continue;
      if (!pathname.startsWith(artifact.index)) continue;
      const file =
        pathname === artifact.index ? pathname + 'index.html' : pathname;
      const bytes = artifact.files.get(file);
      if (bytes) send(200, bytes, file, immutable);
      else send(404, 'Unknown pinned asset', 'error');
      return;
    }
    if (fixtures && pathname === '/__h8g-fixture.js') {
      send(200, fixtures, pathname);
      return;
    }
    if (fixtures && pathname === '/__h8g-fixture') {
      send(
        200,
        '<!doctype html><meta name="doop-h2c2d" content="' +
          origin +
          '"><input type="file"><script src="/__h8g-fixture.js"></script>',
        'index.html',
      );
      return;
    }
    if (pathname === candidate + 'outage-worker.js') {
      send(
        200,
        "self.addEventListener('fetch', event => event.respondWith(new Response('Candidate offline', { status: 503 })));",
        pathname,
      );
      return;
    }
    if (pathname === '/stage-manifest.json') {
      send(200, stageManifest, pathname);
      return;
    }
    if (pathname === '/stage.css') {
      send(200, css, pathname);
      return;
    }
    if (pathname === preparedAsset) {
      send(200, preparedJs, pathname, immutable);
      return;
    }
    if (pathname === candidateAsset) {
      send(200, candidateJs, pathname);
      return;
    }
    if (pathname === paths.prepared || pathname === candidate) {
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; script-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'",
      );
      const body = pathname === paths.prepared ? preparedBody : candidateBody;
      send(
        200,
        shell(
          origin,
          body
            .replaceAll('__FALLBACK__', fallback.index)
            .replaceAll('__ROLLBACK__', rollback.index),
          pathname === paths.prepared ? preparedAsset : candidateAsset,
          pathname === paths.prepared ? preparedIntegrity : candidateIntegrity,
          '/stage.css',
        ),
        'index.html',
      );
      return;
    }
    if (
      pathname === '/' ||
      pathname === '/tasks' ||
      pathname === '/focus' ||
      pathname === '/overview'
    ) {
      send(200, legacyHTML, 'index.html');
      return;
    }
    const file = resolve(historicRoot, '.' + pathname);
    if (!file.startsWith(historicRoot + sep)) {
      send(404, 'Unknown asset', 'error');
      return;
    }
    void readFile(file).then(
      (bytes) => send(200, bytes, file),
      () => send(404, 'Unknown asset', 'error'),
    );
  });
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', done);
  });
  const address = server.address();
  if (!address || typeof address === 'string')
    throw new Error('Expected an isolated TCP origin');
  origin = 'http://127.0.0.1:' + address.port;
  return {
    origin,
    paths,
    candidateAsset,
    candidateAvailable(next: boolean) {
      available = next;
    },
    close() {
      server.closeAllConnections();
      return new Promise<void>((done, fail) =>
        server.close((error) => (error ? fail(error) : done())),
      );
    },
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === resolve('e2e/staging-release/server.ts')
) {
  void startStage(
    Number(process.env['DOOP_STAGING_PORT'] ?? 0),
    process.env['DOOP_STAGING_COMPATIBLE'] === '1',
  )
    .then((stage) => {
      console.log(
        JSON.stringify({ origin: stage.origin, paths: stage.paths }, null, 2),
      );
    })
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
