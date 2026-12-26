import { resolve } from 'node:path';
import { buildFallback } from './build.mjs';

const version = '1.1.0-readonly';
const manifest = await buildFallback(resolve('dist/doop-rollback', version), {
  version,
  label: 'Doop Compatibility Rollback',
});
globalThis.console.log(JSON.stringify(manifest, null, 2));
