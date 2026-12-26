import { isIsoInstant, type IsoInstant } from '../clock/local-date';
import {
  maxBackupDepth,
  maxBackupStructure,
  type BackupV2,
} from '../persistence/backup';
import {
  choice,
  isLegacyHabitRecord,
  isPreferences,
  nullable,
  object,
  recordValidators,
  upgradeLegacyHabit,
} from '../persistence/record-validation';

export const readChunkBytes = 64 * 1024;
export const recoveryBytes = 96 * 1024 * 1024;
export const recordBytes = 2 * 1024 * 1024;
const encoder = new TextEncoder();

const whitespace = /^[ \t\r\n]$/;
const punctuation = '[]{},:';

export class RecoveryError extends Error {
  constructor(
    readonly code:
      | 'file-limit'
      | 'record-limit'
      | 'resource-limit'
      | 'corrupt'
      | 'unsupported'
      | 'references'
      | 'incomplete',
  ) {
    super(code);
  }
}

const corrupt = (): never => {
  throw new RecoveryError('corrupt');
};

export function recoveryBudget(signal?: AbortSignal) {
  const end = performance.now() + 90_000;
  return () => {
    signal?.throwIfAborted();
    if (performance.now() > end) throw new RecoveryError('resource-limit');
  };
}

async function* lex(
  file: Blob,
  check: () => void,
  tokenLimit = recordBytes,
): AsyncGenerator<string, void> {
  if (file.size > recoveryBytes) throw new RecoveryError('file-limit');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let pending = '';
  let mode: 'none' | 'string' | 'atom' = 'none';
  let escaped = false;

  for (let offset = 0; offset < file.size; offset += readChunkBytes) {
    check();
    const bytes = await file
      .slice(offset, offset + readChunkBytes)
      .arrayBuffer();
    let chunk: string;
    try {
      chunk = decoder.decode(bytes, {
        stream: offset + bytes.byteLength < file.size,
      });
    } catch {
      return corrupt();
    }
    let start = 0;
    for (let index = 0; index < chunk.length; index++) {
      const char = chunk[index];
      if (mode === 'none') {
        if (punctuation.includes(char)) yield char;
        else if (!whitespace.test(char)) {
          start = index;
          mode = char === '"' ? 'string' : 'atom';
          escaped = false;
        }
        continue;
      }
      if (pending.length + index - start + 1 > tokenLimit)
        throw new RecoveryError('record-limit');
      if (mode === 'string') {
        if (escaped) escaped = false;
        else if (char === '\\') escaped = true;
        else if (char === '"') {
          yield pending + chunk.slice(start, index + 1);
          pending = '';
          mode = 'none';
        }
      } else if (
        whitespace.test(char) ||
        punctuation.includes(char) ||
        char === '"'
      ) {
        yield pending + chunk.slice(start, index);
        pending = '';
        mode = 'none';
        index--;
      }
    }
    if (mode !== 'none') pending += chunk.slice(start);
  }
  if (mode === 'string') corrupt();
  if (mode === 'atom') yield pending;
}

class Reader {
  private token: string | undefined;
  private structure = 0;

  constructor(
    private readonly input: AsyncGenerator<string>,
    private readonly frameLimit = recordBytes,
    private readonly canonicalNumbers = false,
  ) {}

  async peek() {
    if (this.token === undefined) {
      this.token = (await this.input.next()).value;
      if (
        this.token !== undefined &&
        this.token.length === 1 &&
        '[{,:'.includes(this.token) &&
        ++this.structure > maxBackupStructure
      )
        throw new RecoveryError('resource-limit');
    }
    return this.token;
  }

  async take() {
    const value = await this.peek();
    this.token = undefined;
    return value;
  }

  async expect(token: string) {
    if ((await this.take()) !== token) corrupt();
  }

  async fields(consume: (key: string) => Promise<void>): Promise<void> {
    const seen = new Set<string>();
    await this.expect('{');
    if ((await this.peek()) !== '}') {
      do {
        const key = parse((await this.take()) ?? '');
        if (typeof key !== 'string' || seen.has(key)) return corrupt();
        seen.add(key);
        await this.expect(':');
        await consume(key);
      } while ((await this.peek()) === ',' && (await this.take()));
    }
    await this.expect('}');
  }

  async rows(
    outerDepth: number,
    consume: (value: unknown) => void,
  ): Promise<void> {
    await this.expect('[');
    if ((await this.peek()) !== ']') {
      do {
        consume((await this.value(outerDepth)).value);
      } while ((await this.peek()) === ',' && (await this.take()));
    }
    await this.expect(']');
  }

  async value(outerDepth: number): Promise<{ raw: string; value: unknown }> {
    const pieces: string[] = [];
    const stack: (Set<string> | null)[] = [];
    let units = 0;
    do {
      const token = await this.take();
      if (token === undefined) return corrupt();
      if (
        this.canonicalNumbers &&
        /^[-0-9]/.test(token) &&
        token !== JSON.stringify(Number(token))
      )
        return corrupt();
      units += token.length;
      if (units > this.frameLimit) throw new RecoveryError('record-limit');
      if (token === '{' || token === '[') {
        stack.push(token === '{' ? new Set() : null);
        if (stack.length + outerDepth > maxBackupDepth)
          throw new RecoveryError('resource-limit');
      } else if (token === '}' || token === ']') {
        const top = stack.pop();
        if (top === undefined || (top === null) !== (token === ']')) corrupt();
      } else if (token === ':') {
        const top = stack.at(-1);
        if (!(top instanceof Set)) return corrupt();
        const key = parse(pieces.at(-1) ?? '');
        if (typeof key !== 'string' || top.has(key)) return corrupt();
        top.add(key);
      }
      pieces.push(token);
    } while (stack.length);
    const raw = pieces.join(' ');
    if (
      this.frameLimit === recordBytes &&
      encoder.encode(raw).length > recordBytes
    )
      throw new RecoveryError('record-limit');
    return { raw, value: parse(raw) };
  }
}

function parse(raw: string): unknown {
  try {
    const result: unknown = JSON.parse(raw);
    return result;
  } catch {
    return corrupt();
  }
}

const collections = [
  'tasks',
  'habits',
  'schedules',
  'completions',
  'sessions',
] as const;
type Collection = (typeof collections)[number];
type RecordValue = BackupV2[Collection][number];
export interface FramedRow {
  collection: Collection;
  raw: string;
  value: RecordValue;
}
const settingsGuard = object<BackupV2['settings']>({
  preferences: isPreferences,
  workspace: nullable(recordValidators.settings),
});

export interface LegacyHeader {
  version: 1 | 2;
  exportedAt: IsoInstant;
  settings: BackupV2['settings'];
}

export async function readSmallDocument(file: Blob): Promise<unknown> {
  if (file.size > 1024 * 1024) throw new RecoveryError('file-limit');
  const reader = new Reader(lex(file, recoveryBudget()));
  const { value } = await reader.value(0);
  if ((await reader.peek()) !== undefined) return corrupt();
  return value;
}

export async function readBoundedDocument(
  file: Blob,
  limit: number,
  signal?: AbortSignal,
): Promise<unknown> {
  if (file.size > limit) throw new RecoveryError('file-limit');
  const check = recoveryBudget(signal);
  check();
  const reader = new Reader(lex(file, check, limit), limit, true);
  const { value } = await reader.value(0);
  if ((await reader.peek()) !== undefined) return corrupt();
  check();
  return value;
}

// Frame the known large collections individually. Only validated bounded frames
// are parsed; callers still validate the assembled authoritative records.
export async function readFramedDocument(
  file: Blob,
  sections: ReadonlyMap<string, ReadonlySet<string>>,
  signal?: AbortSignal,
): Promise<unknown> {
  const check = recoveryBudget(signal);
  if (file.size > recoveryBytes) throw new RecoveryError('file-limit');
  check();
  const reader = new Reader(lex(file, check), recordBytes, true);
  const root = new Map<string, unknown>();
  await reader.fields(async (key) => {
    const collections = sections.get(key);
    if (!collections) {
      root.set(key, (await reader.value(1)).value);
      return;
    }
    const section = new Map<string, unknown>();
    await reader.fields(async (member) => {
      if (!collections.has(member)) {
        section.set(member, (await reader.value(2)).value);
        return;
      }
      const rows: unknown[] = [];
      await reader.rows(3, (row) => {
        check();
        rows.push(row);
      });
      section.set(member, rows);
    });
    root.set(key, Object.fromEntries(section));
  });
  if ((await reader.peek()) !== undefined) return corrupt();
  check();
  return Object.fromEntries(root);
}

export const isLegacyHeader = object<LegacyHeader>({
  version: choice(1, 2),
  exportedAt: isIsoInstant,
  settings: settingsGuard,
});

export async function scanLegacy(
  file: Blob,
  consume: (row: FramedRow) => Promise<void>,
  check = recoveryBudget(),
): Promise<LegacyHeader> {
  const reader = new Reader(lex(file, check));
  const keys = new Set<string>();
  let version: LegacyHeader['version'] | undefined;
  let exportedAt: LegacyHeader['exportedAt'] | undefined;
  let settings: LegacyHeader['settings'] | undefined;
  let habitVersion: 1 | 2 | undefined;
  await reader.expect('{');
  do {
    const key = parse((await reader.take()) ?? '');
    if (typeof key !== 'string' || keys.has(key)) return corrupt();
    keys.add(key);
    await reader.expect(':');
    const collection = collections.find((name) => name === key);
    if (collection) {
      await reader.expect('[');
      if ((await reader.peek()) !== ']') {
        do {
          check();
          const { raw, value } = await reader.value(2);
          if (collection === 'habits') {
            const old = isLegacyHabitRecord(value);
            if (!old && !recordValidators.habits(value)) return corrupt();
            const observed = old ? 1 : 2;
            if (habitVersion !== undefined && habitVersion !== observed)
              return corrupt();
            habitVersion = observed;
            if (old) {
              let normalized: BackupV2['habits'][number];
              try {
                normalized = upgradeLegacyHabit(value);
              } catch {
                return corrupt();
              }
              await consume({ collection, raw, value: normalized });
              continue;
            }
          }
          if (!recordValidators[collection](value)) return corrupt();
          await consume({ collection, raw, value });
        } while ((await reader.peek()) === ',' && (await reader.take()));
      }
      await reader.expect(']');
    } else {
      const { value } = await reader.value(1);
      if (key === 'format') {
        if (value !== 'doop-backup') throw new RecoveryError('unsupported');
      } else if (key === 'version') {
        if (value !== 1 && value !== 2) throw new RecoveryError('unsupported');
        version = value;
      } else if (key === 'exportedAt' && isIsoInstant(value))
        exportedAt = value;
      else if (key === 'settings' && settingsGuard(value)) settings = value;
      else return corrupt();
    }
  } while ((await reader.peek()) === ',' && (await reader.take()));
  await reader.expect('}');
  if (
    (await reader.peek()) !== undefined ||
    keys.size !== 9 ||
    !version ||
    !exportedAt ||
    !settings ||
    (habitVersion !== undefined && habitVersion !== version)
  )
    return corrupt();
  return { version, exportedAt, settings };
}
