import { createServer } from 'node:http';
import { log } from 'node:console';
import { fileURLToPath, URL } from 'node:url';
import { build } from 'esbuild';

const [script] = (
  await build({
    entryPoints: [
      fileURLToPath(new URL('./external-file-entry.ts', import.meta.url)),
    ],
    bundle: true,
    write: false,
    platform: 'browser',
    format: 'iife',
  })
).outputFiles;

const server = createServer((request, response) => {
  const address = server.address();
  if (!address || typeof address === 'string') {
    response.writeHead(503).end();
    return;
  }
  const origin = 'http://127.0.0.1:' + address.port;
  if (request.headers.host !== '127.0.0.1:' + address.port) {
    response.writeHead(400).end();
    return;
  }
  if (request.url === '/harness.js') {
    response
      .writeHead(200, { 'Content-Type': 'text/javascript' })
      .end(script.text);
  } else if (request.url === '/') {
    response
      .writeHead(200, { 'Content-Type': 'text/html' })
      .end(
        '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
          '<meta name="doop-h2c2" content="' +
          origin +
          '">' +
          '<title>Doop external safety file test</title></head><body>' +
          '<h1>Doop external safety file test</h1>' +
          '<p>This page writes a synthetic backup. Choose a temporary test folder.</p>' +
          '<button type="button" disabled>Write and verify safety file</button> ' +
          '<output aria-live="polite">Preparing a synthetic snapshot.</output>' +
          '<script src="/harness.js"></script></body></html>',
      );
  } else {
    response.writeHead(404).end();
  }
});

server.listen(0, '127.0.0.1', () => {
  log('http://127.0.0.1:' + server.address().port);
});
