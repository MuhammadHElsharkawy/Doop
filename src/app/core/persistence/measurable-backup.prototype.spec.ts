// @vitest-environment node
import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { decodeBackup, maxBackupBytes } from './backup';
import {
  adoptLegacy,
  decodePortable,
  encodeV3,
  maxQuantity,
  outcome,
  parseQuantity,
} from '../../../../e2e/measurable-backup/contract';
import { MeasurablePreview } from '../../../../e2e/measurable-backup/store';
import { day, fixture } from '../../../../e2e/measurable-backup/fixtures';

const today = day('2026-03-09');
const correctedDay = day('2026-03-07');
const fileOf = (value: unknown) => new Blob([JSON.stringify(value)]);
const newName = () => 'doop-h4d-' + crypto.randomUUID();
const currentLog = {
  operation: 'current-log',
  fence: 1,
  habitId: 'reading',
  date: today,
  targetId: 'target-b',
  scheduleId: 'current',
  amount: 100,
  mode: { kind: 'add' } as const,
};

async function ready() {
  const name = newName();
  const db = await MeasurablePreview.open(name);
  try {
    await db.restore(await encodeV3(fixture), 0);
    return { name, db };
  } catch (error) {
    db.close();
    throw error;
  }
}

describe('isolated measurable backup v3 contract', () => {
  it('parses bounded decimal increments into exact thousandths without rounding', () => {
    expect(parseQuantity('0.1')).toBe(100);
    expect(parseQuantity('0.001')).toBe(1);
    expect(parseQuantity('0')).toBe(0);
    expect(parseQuantity('999999999.999')).toBe(maxQuantity);
    for (const bad of [
      '1000000000',
      '0.0001',
      '1.',
      '1e3',
      '-0',
      '01',
      '١٫٢',
      ' 4',
      'NaN',
    ])
      expect(parseQuantity(bad)).toBeNull();
  });

  it('round-trips mixed histories and compares restored outcomes and workspace provenance', async () => {
    const source = await ready();
    const target = await MeasurablePreview.open(newName());
    try {
      const file = await source.db.export();
      await target.restore(file, 0);
      const { backup } = await target.snapshot();
      expect(backup).toEqual(fixture);
      expect(outcome(backup, 'reading', today)).toEqual({
        eligible: 3,
        completed: 2,
        current: 1,
        longest: 1,
        partial: false,
      });
      expect(outcome(backup, 'walk', today)).toEqual({
        eligible: 3,
        completed: 2,
        current: 0,
        longest: 2,
        partial: false,
      });
      expect(outcome(backup, 'reading', today)).toEqual(
        outcome((await source.db.snapshot()).backup, 'reading', today),
      );
      expect(decodeBackup(await file.text())).toEqual({
        ok: false,
        reason: 'unsupported-version',
      });
    } finally {
      source.db.close();
      target.close();
    }
  });

  it('preserves earlier outcomes across a correction and an effective target edit, including after restore', async () => {
    const { db } = await ready();
    const target = await MeasurablePreview.open(newName());
    try {
      await db.log(
        {
          ...currentLog,
          operation: 'correct-history',
          date: correctedDay,
          scheduleId: 'prior',
          targetId: 'target-a',
          mode: { kind: 'edit', revision: 1 },
          amount: 20_250,
        },
        today,
      );
      expect(
        outcome((await db.snapshot()).backup, 'reading', today)?.current,
      ).toBe(3);
      await db.log(currentLog, today);
      await db.setTarget(
        1,
        {
          ...fixture.targets[1],
          id: 'target-c',
          revision: 3,
          from: today,
          target: 100,
        },
        today,
      );
      const source = (await db.snapshot()).backup;
      expect(source.targets).toHaveLength(3);
      expect(source.totals.find((row) => row.date === today)).toMatchObject({
        total: 100,
        targetId: 'target-b',
      });
      expect(outcome(source, 'reading', today)).toEqual({
        eligible: 4,
        completed: 4,
        current: 4,
        longest: 4,
        partial: false,
      });
      await target.restore(await db.export(), 0);
      const result = (await target.snapshot()).backup;
      expect(result).toEqual(source);
      expect(outcome(result, 'reading', today)).toEqual(
        outcome(source, 'reading', today),
      );
    } finally {
      db.close();
      target.close();
    }
  });

  it('keeps inactive and newly unscheduled records as evidence without counting them', async () => {
    const changed = structuredClone(fixture);
    changed.base.habits[0].archivePeriods = [
      { from: correctedDay, until: day('2026-03-08') },
    ];
    changed.base.schedules[1].weekdays = [1];
    const db = await MeasurablePreview.open(newName());
    try {
      await db.restore(await encodeV3(changed), 0);
      const after = (await db.snapshot()).backup;
      expect(after).toEqual(changed);
      expect(outcome(after, 'reading', today)).toMatchObject({
        completed: 1,
        eligible: 1,
        longest: 1,
        current: 0,
      });
      await expect(
        db.log(
          {
            ...currentLog,
            date: correctedDay,
            targetId: 'target-a',
            scheduleId: 'prior',
          },
          today,
        ),
      ).rejects.toThrow('Ineligible');
      await expect(
        db.log({ ...currentLog, date: day('2026-03-10') }, today),
      ).rejects.toThrow('Ineligible');
      await expect(
        db.log({ ...currentLog, date: day('2026-03-08') }, today),
      ).rejects.toThrow('Ineligible');
    } finally {
      db.close();
    }
  });

  it('serializes concurrent adds, reconciles a retry, and rejects stale edits and overflow', async () => {
    const { name, db } = await ready();
    const peer = await MeasurablePreview.open(name);
    try {
      await Promise.all([
        db.log(currentLog, today),
        peer.log({ ...currentLog, operation: 'peer', amount: 200 }, today),
      ]);
      await expect(peer.log(currentLog, today)).resolves.toMatchObject({
        total: 100,
        revision: 1,
      });
      await expect(
        peer.log({ ...currentLog, amount: 300 }, today),
      ).rejects.toThrow('Operation identity conflict');
      const stale = {
        ...currentLog,
        operation: 'edit',
        mode: { kind: 'edit', revision: 1 } as const,
        amount: 0,
      };
      await expect(db.log(stale, today)).rejects.toThrow('Stale total');
      await expect(
        db.log(
          { ...currentLog, operation: 'overflow', amount: maxQuantity },
          today,
        ),
      ).rejects.toThrow('Quantity overflow');
      await expect(
        db.log({ ...stale, mode: { kind: 'edit', revision: 2 } }, today),
      ).resolves.toMatchObject({ total: 0, revision: 3 });
      const { backup } = await db.snapshot();
      expect(backup.totals.find((row) => row.date === today)).toMatchObject({
        total: 0,
      });
      expect(
        backup.totals.find((row) => row.date === correctedDay)?.total,
      ).toBe(19_750);
    } finally {
      peer.close();
      db.close();
    }
  });

  it('keeps original data after aborted restore and fences stale mutations and receipts after reset', async () => {
    const { db } = await ready();
    try {
      await db.log(currentLog, today);
      const before = await db.snapshot();
      const empty = adoptLegacy(
        { ...fixture.base, habits: [], schedules: [], completions: [] },
        fixture.workspace,
      );
      await expect(db.restore(await encodeV3(empty), 1, true)).rejects.toThrow(
        'Injected transaction abort',
      );
      expect(await db.snapshot()).toEqual(before);
      await expect(db.restore(new Blob(['{']), 1)).rejects.toThrow(
        'invalid-json',
      );
      expect(await db.snapshot()).toEqual(before);
      await db.reset(1);
      expect(await db.snapshot()).toMatchObject({
        fence: 2,
        backup: {
          workspace: { id: fixture.workspace.id, generation: 9 },
          targets: [],
          totals: [],
        },
      });
      await expect(db.log(currentLog, today)).rejects.toThrow(
        'Stale workspace',
      );
      await expect(db.log({ ...currentLog, fence: 2 }, today)).rejects.toThrow(
        'Ineligible',
      );
    } finally {
      db.close();
    }
  });

  it('reads v1 and v2 as binary and restores legacy content without inventing an identity', async () => {
    const db = await MeasurablePreview.open(newName());
    try {
      const v1 = {
        ...fixture.base,
        version: 1,
        habits: fixture.base.habits.map(({ deletedLocalDate, ...row }) => {
          expect(deletedLocalDate).toBeNull();
          return row;
        }),
      };
      const before = await db.snapshot();
      await expect(decodePortable(fileOf(v1))).resolves.toEqual({
        ok: true,
        backup: fixture.base,
      });
      await expect(decodePortable(fileOf(fixture.base))).resolves.toEqual({
        ok: true,
        backup: fixture.base,
      });
      await db.restore(fileOf(v1), 0);
      expect(await db.snapshot()).toMatchObject({
        fence: 1,
        backup: {
          workspace: { id: before.backup.workspace.id },
          base: fixture.base,
          targets: [],
          totals: [],
        },
      });
    } finally {
      db.close();
    }
  });

  it('rejects malformed quantities, duplicate dates, dangling references, ambiguous keys and unsupported versions', async () => {
    for (const token of ['20500.000000000000001', '2.05e4']) {
      const json = JSON.stringify(fixture).replace(
        '"total":20500',
        '"total":' + token,
      );
      await expect(decodePortable(new Blob([json]))).resolves.toEqual({
        ok: false,
        reason: 'invalid-data',
      });
    }
    const malformed = [
      { ...fixture, totals: [{ ...fixture.totals[0], total: '20.5' }] },
      { ...fixture, totals: [{ ...fixture.totals[0], total: 1.5 }] },
      { ...fixture, targets: [{ ...fixture.targets[0], target: 0 }] },
      {
        ...fixture,
        targets: [{ ...fixture.targets[0], unit: { id: 'blank', label: ' ' } }],
      },
      {
        ...fixture,
        workspace: { ...fixture.workspace, workspaceSecret: true },
      },
    ];
    for (const item of malformed)
      await expect(decodePortable(fileOf(item))).resolves.toEqual({
        ok: false,
        reason: 'invalid-data',
      });
    for (const totals of [
      [{ ...fixture.totals[0], targetId: 'absent' }],
      [...fixture.totals, { ...fixture.totals[0], id: 'duplicate-date' }],
    ])
      await expect(
        decodePortable(fileOf({ ...fixture, totals })),
      ).resolves.toEqual({ ok: false, reason: 'invalid-references' });
    await expect(
      decodePortable(
        new Blob([
          JSON.stringify(fixture).replace(
            '"version":3',
            '"version":3,"version":3',
          ),
        ]),
      ),
    ).resolves.toEqual({ ok: false, reason: 'invalid-data' });
    await expect(
      decodePortable(fileOf({ ...fixture, version: 4 })),
    ).resolves.toEqual({ ok: false, reason: 'unsupported-version' });
    await expect(
      decodePortable(new Blob([new Uint8Array([0xc0, 0xff])])),
    ).resolves.toEqual({ ok: false, reason: 'invalid-json' });
    await expect(decodePortable(new Blob(['['.repeat(17)]))).resolves.toEqual({
      ok: false,
      reason: 'resource-limit',
    });
  });

  it('verifies a near-cap mixed backup, refuses oversized output and propagates abort and serializer failure', async () => {
    const size = maxBackupBytes - 16_384;
    const description = 'x'.repeat(size);
    const large = {
      ...fixture,
      base: {
        ...fixture.base,
        habits: [
          { ...fixture.base.habits[0], description },
          fixture.base.habits[1],
        ],
      },
    };
    const file = await encodeV3(large);
    expect(file.size).toBeGreaterThan(maxBackupBytes - 16_384);
    expect(file.size).toBeLessThanOrEqual(maxBackupBytes);
    const decoded = await decodePortable(file);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) expect(decoded.backup).toEqual(large);
    await expect(
      decodePortable(new Blob([file, 'x'.repeat(16_384)])),
    ).resolves.toEqual({ ok: false, reason: 'too-large' });
    const destination = await MeasurablePreview.open(newName());
    try {
      await destination.restore(file, 0);
      const restored = (await destination.snapshot()).backup;
      expect(restored).toEqual(large);
      expect(outcome(restored, 'reading', today)).toEqual(
        outcome(large, 'reading', today),
      );
    } finally {
      destination.close();
    }
    large.base.habits[0].description += 'x'.repeat(16_384);
    await expect(encodeV3(large)).rejects.toMatchObject({
      reason: 'too-large',
    });
    const controller = new AbortController();
    const pending = encodeV3(fixture, controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    const bad = structuredClone(fixture);
    Object.defineProperty(bad.workspace, 'toJSON', {
      value: () => {
        throw new Error('injected');
      },
    });
    await expect(encodeV3(bad)).rejects.toMatchObject({
      reason: 'serialization',
    });
    const transformed = structuredClone(fixture);
    Object.defineProperty(transformed.workspace, 'toJSON', {
      value: () => ({ ...fixture.workspace, revision: 99 }),
    });
    await expect(encodeV3(transformed)).rejects.toMatchObject({
      reason: 'validation',
    });
    const reader = vi
      .spyOn(file, 'arrayBuffer')
      .mockRejectedValueOnce(new Error('failed read'));
    await expect(decodePortable(file)).resolves.toEqual({
      ok: false,
      reason: 'invalid-json',
    });
    reader.mockRestore();
  }, 30_000);
});
