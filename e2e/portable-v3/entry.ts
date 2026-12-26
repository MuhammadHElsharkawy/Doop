import {
  adoptLegacy,
  decodePortable,
  decodeRecoveryPortable,
  encodePortable,
} from './codec';
import {
  convertOversizedLegacy,
  scanOriginalLegacy,
} from './legacy-conversion';
import { buildProgress } from '../../src/app/features/progress/domain/progress-report';
import { day } from '../measurable-backup/fixtures';
import { metrics, mixedWorkspace } from './fixture';
import { openFixture } from './native-workspace';

export const harness = {
  adoptLegacy,
  decodePortable,
  decodeRecoveryPortable,
  convertOversizedLegacy,
  scanOriginalLegacy,
  buildProgress,
  day,
  encodePortable,
  metrics,
  mixedWorkspace,
  openFixture,
};
declare global {
  interface Window {
    doopH8a: typeof harness;
  }
}
window.doopH8a = harness;
