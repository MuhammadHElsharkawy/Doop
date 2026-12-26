import { backupFixture, inputFile, mockFile } from './fixtures';
import {
  browserPicker,
  disposableName,
  ProtectedReplaceHarness,
} from './harness';

const kit = {
  backupFixture,
  inputFile,
  mockFile,
  browserPicker,
  disposableName,
  open: ProtectedReplaceHarness.open,
};

declare global {
  interface Window {
    protectedReplaceTest: typeof kit;
    prototypeWorkspace: ProtectedReplaceHarness;
    prototypeNotification: number;
  }
}

window.protectedReplaceTest = kit;
