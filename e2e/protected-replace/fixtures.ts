import { toLocalDate, toIsoInstant } from '../../src/app/core/clock/local-date';
import {
  encodeBackup,
  type BackupV2,
} from '../../src/app/core/persistence/backup';
import { defaultFocusSettings } from '../../src/app/features/focus/domain/focus-settings';
import type { Picker } from './harness';

const day = toLocalDate(new Date(2026, 2, 8));
const at = toIsoInstant(new Date('2026-03-08T00:00:00.000Z'));
const historical = { createdAt: at, updatedAt: at, deletedAt: at };

export function backupFixture(prefix = 'import'): BackupV2 {
  const title = 'مراجعة ' + prefix + ' 😀';
  const habitId = prefix + '-habit';
  return {
    format: 'doop-backup',
    version: 2,
    exportedAt: at,
    tasks: [
      {
        ...historical,
        id: prefix + '-task',
        title,
        priority: 'high',
        status: 'completed',
        completedAt: at,
        dueDate: day,
        expectedSessions: null,
      },
    ],
    habits: [
      {
        ...historical,
        id: habitId,
        name: 'قراءة',
        description: null,
        startDate: day,
        status: 'active',
        archivedAt: null,
        deletedLocalDate: 'unknown',
        archivePeriods: [{ from: day, until: day }],
      },
    ],
    schedules: [
      {
        id: prefix + '-schedule',
        habitId,
        weekdays: [0, 6],
        effectiveFrom: day,
        effectiveTo: null,
        createdAt: at,
      },
    ],
    completions: [
      {
        id: prefix + '-completion',
        habitId,
        habitNameSnapshot: 'قراءة',
        scheduledDate: day,
        completedAt: at,
      },
    ],
    sessions: [
      {
        id: prefix + '-session',
        type: 'stopwatch',
        status: 'completed',
        taskId: prefix + '-task',
        taskTitleSnapshot: title,
        actualDurationSeconds: 60,
        plannedDurationSeconds: null,
        startedAt: toIsoInstant(new Date('2026-03-07T23:59:00.000Z')),
        endedAt: at,
        completionLocalDate: day,
        completionTimezoneOffsetMinutes: 0,
      },
    ],
    settings: {
      workspace: {
        ...defaultFocusSettings,
        weekStartsOn: 6,
        ambientVolume: 37,
      },
      preferences: { appearance: 'dark', theme: 'indigo', language: 'ar' },
    },
  };
}

export function inputFile(backup = backupFixture(), version: 1 | 2 = 2): Blob {
  if (version === 2) return new Blob([encodeBackup(backup)]);
  const habits = backup.habits.map(({ deletedLocalDate, ...legacy }) => {
    if (deletedLocalDate !== 'unknown')
      throw new Error('Expected unknown legacy deletion date');
    return legacy;
  });
  return new Blob([JSON.stringify({ ...backup, version, habits })]);
}

export function mockFile(
  mode:
    | 'ok'
    | 'cancel'
    | 'partial'
    | 'mismatch'
    | 'write-error'
    | 'close-error' = 'ok',
) {
  let saved = new Blob();
  let closed = false;
  const picker: Picker = async () => {
    if (mode === 'cancel') throw new DOMException('Canceled', 'AbortError');
    return {
      async createWritable() {
        return {
          async write(file) {
            if (mode === 'write-error')
              throw new DOMException('Write quota', 'QuotaExceededError');
            saved = mode === 'partial' ? file.slice(0, -1) : file;
          },
          async close() {
            if (mode === 'close-error') throw new Error('close-failed');
            closed = true;
          },
          async abort() {},
        };
      },
      async getFile() {
        if (!closed) throw new Error('file-not-closed');
        return mode === 'mismatch' ? new Blob(['x', saved.slice(1)]) : saved;
      },
    };
  };
  return { picker, read: () => saved };
}
