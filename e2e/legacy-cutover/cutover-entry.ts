import { CutoverProbe, requireFixtureOrigin } from './browser-entry';

requireFixtureOrigin('/__cutover');
window.doopCutover = new CutoverProbe();
