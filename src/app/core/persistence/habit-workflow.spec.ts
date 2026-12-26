import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  addCalendarDays,
  toIsoInstant,
  toLocalDate,
} from '../clock/local-date';
import { WorkspaceDatabase } from '../database/workspace-database';
import { createRecordId } from '../domain/record-id';
import type { Habit, HabitSchedule } from '../domain/workspace-records';
import { decodeBackupFile } from './backup';
import { WorkspaceRepository } from './workspace.repository';

const date = new Date(2024, 1, 29, 12);
const day = toLocalDate(date);
const yesterday = addCalendarDays(day, -1);
const tomorrow = addCalendarDays(day, 1);
const now = toIsoInstant(date);
const later = toIsoInstant(new Date(date.getTime() + 60_000));
const habit: Habit = {
  id: 'habit',
  name: 'Original name',
  description: null,
  startDate: day,
  status: 'active',
  archivedAt: null,
  archivePeriods: [],
  createdAt: now,
  updatedAt: now,
  deletedAt: null,
  deletedLocalDate: null,
};
const schedule: HabitSchedule = {
  id: 'schedule',
  habitId: habit.id,
  weekdays: [4],
  effectiveFrom: day,
  effectiveTo: null,
  createdAt: now,
};

describe('habit workflow transactions', () => {
  let db: WorkspaceDatabase;
  let repository: WorkspaceRepository;

  beforeEach(() => {
    db = new WorkspaceDatabase(createRecordId());
    repository = new WorkspaceRepository(db);
  });
  afterEach(() => db.close());

  it('rolls back creation and a schedule edit when a schedule ID is already taken', async () => {
    await repository.habits.createWithSchedule(habit, schedule);
    await expect(
      repository.habits.createWithSchedule(
        { ...habit, id: 'second' },
        { ...schedule, habitId: 'second' },
      ),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    await expect(repository.habits.get('second')).resolves.toBeUndefined();
    await expect(
      repository.habits.editWithSchedule(
        habit,
        { name: 'Uncommitted', description: null, startDate: day },
        [5],
        'schedule',
        tomorrow,
        later,
      ),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    expect(await repository.schedules.get('schedule')).toEqual(schedule);
    expect(await repository.habits.get(habit.id)).toEqual(habit);
  });

  it('inserts one scheduled occurrence, rejects unscheduled dates and checks the occurrence identity on undo', async () => {
    await repository.habits.createWithSchedule(habit, schedule);
    await expect(
      repository.completions.setOccurrence(habit.id, tomorrow, {
        complete: true,
        id: 'invalid',
        now,
      }),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    await Promise.all([
      repository.completions.setOccurrence(habit.id, day, {
        complete: true,
        id: 'first',
        now,
      }),
      repository.completions.setOccurrence(habit.id, day, {
        complete: true,
        id: 'second',
        now,
      }),
    ]);
    expect(await repository.completions.list()).toHaveLength(1);
    await expect(
      repository.completions.setOccurrence(habit.id, day, {
        complete: false,
        id: 'stale',
      }),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    await repository.completions.setOccurrence(habit.id, day, {
      complete: false,
      id: 'first',
    });
    expect(await repository.completions.list()).toEqual([]);
  });

  it('versions an effective schedule and keeps the completion snapshot through rename, archive, restore and deletion', async () => {
    await repository.habits.createWithSchedule(habit, schedule);
    await repository.completions.setOccurrence(habit.id, day, {
      complete: true,
      id: 'done',
      now,
    });
    await repository.habits.editWithSchedule(
      habit,
      { name: 'New name', description: null, startDate: day },
      [5],
      'next',
      tomorrow,
      later,
    );
    expect(await repository.schedules.get(schedule.id)).toMatchObject({
      weekdays: [4],
      effectiveTo: tomorrow,
    });
    expect(await repository.schedules.get('next')).toMatchObject({
      weekdays: [5],
      effectiveFrom: tomorrow,
      effectiveTo: null,
    });
    await repository.habits.setArchived(habit.id, true, tomorrow, later);
    await expect(
      repository.completions.setOccurrence(habit.id, tomorrow, {
        complete: true,
        id: 'invalid',
        now,
      }),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    const resumed = addCalendarDays(tomorrow, 2);
    await repository.habits.setArchived(habit.id, false, resumed, later);
    await repository.habits.softDelete(
      habit.id,
      later,
      addCalendarDays(resumed, 1),
    );
    expect(await repository.habits.list()).toEqual([]);
    const history = await repository.habits.readHistory();
    expect(history.habits[0]).toMatchObject({
      archivePeriods: [{ from: tomorrow, until: resumed }],
      deletedLocalDate: addCalendarDays(resumed, 1),
    });
    expect(history.completions[0]).toMatchObject({
      habitNameSnapshot: 'Original name',
      scheduledDate: day,
    });
  });

  it('applies edits today while preserving prior eligibility and today’s completion across repeated edits and reopen', async () => {
    const existing = { ...habit, startDate: yesterday };
    const details = {
      name: existing.name,
      description: null,
      startDate: yesterday,
    };
    const first = {
      ...schedule,
      effectiveFrom: yesterday,
      weekdays: [3, 4],
    } satisfies HabitSchedule;
    await repository.habits.createWithSchedule(existing, first);
    await repository.completions.setOccurrence(habit.id, day, {
      complete: true,
      id: 'today-done',
      now,
    });
    const completion = await repository.completions.getOccurrence(
      habit.id,
      day,
    );

    await repository.habits.editWithSchedule(
      existing,
      details,
      [5],
      'today',
      day,
      later,
    );
    expect(await repository.schedules.get(first.id)).toEqual({
      ...first,
      effectiveTo: day,
    });
    expect(await repository.schedules.get('today')).toMatchObject({
      weekdays: [5],
      effectiveFrom: day,
      effectiveTo: null,
    });
    await expect(
      repository.completions.setOccurrence(habit.id, day, {
        complete: true,
        id: 'unscheduled',
        now,
      }),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    expect(await repository.completions.getOccurrence(habit.id, day)).toEqual(
      completion,
    );

    await repository.habits.editWithSchedule(
      { ...existing, updatedAt: later },
      details,
      [4, 5],
      'unused',
      day,
      later,
    );
    db.close();
    expect(await repository.schedules.list()).toEqual([
      { ...first, effectiveTo: day },
      {
        ...first,
        id: 'today',
        weekdays: [4, 5],
        effectiveFrom: day,
        createdAt: later,
      },
    ]);
    await repository.completions.setOccurrence(habit.id, day, {
      complete: true,
      id: 'duplicate',
      now,
    });
    expect(await repository.completions.list()).toEqual([completion]);
  });

  it('supersedes a pending legacy schedule without touching dates before today', async () => {
    const existing = { ...habit, startDate: yesterday };
    const details = {
      name: existing.name,
      description: null,
      startDate: yesterday,
    };
    const first = { ...schedule, effectiveFrom: yesterday };
    await repository.habits.createWithSchedule(existing, first);
    await repository.schedules.replace({
      ...schedule,
      id: 'pending',
      effectiveFrom: tomorrow,
      weekdays: [5],
    });
    await repository.habits.editWithSchedule(
      existing,
      details,
      [4, 5],
      'new',
      day,
      later,
    );
    expect(await repository.schedules.get(first.id)).toEqual({
      ...first,
      effectiveTo: day,
    });
    expect(await repository.schedules.get('pending')).toMatchObject({
      effectiveFrom: day,
      effectiveTo: null,
      weekdays: [4, 5],
    });
    expect(await repository.schedules.list()).toHaveLength(2);
  });

  it('changes a future start before it takes effect and updates a pending schedule without adding a duplicate interval', async () => {
    const future = { ...habit, startDate: tomorrow };
    await repository.habits.createWithSchedule(future, {
      ...schedule,
      effectiveFrom: tomorrow,
    });
    await repository.habits.editWithSchedule(
      future,
      { name: future.name, description: null, startDate: day },
      [4, 5],
      'ignored',
      day,
      later,
    );
    expect(await repository.schedules.list()).toEqual([
      { ...schedule, weekdays: [4, 5], createdAt: later },
    ]);
    await expect(
      repository.habits.editWithSchedule(
        future,
        { name: future.name, description: null, startDate: tomorrow },
        [5],
        'stale',
        day,
        now,
      ),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
  });

  it('checks historical eligibility, future dates and the displayed schedule inside the write', async () => {
    const historicalHabit = { ...habit, startDate: yesterday };
    const historicalSchedule = {
      ...schedule,
      effectiveFrom: yesterday,
      weekdays: [3, 4, 5],
    } satisfies HabitSchedule;
    await repository.habits.createWithSchedule(
      historicalHabit,
      historicalSchedule,
    );
    await expect(
      repository.completions.setOccurrence(
        habit.id,
        tomorrow,
        { complete: true, id: 'future', now },
        undefined,
        { today: day, schedule: historicalSchedule, followsToday: false },
      ),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    await expect(
      repository.completions.setOccurrence(
        habit.id,
        yesterday,
        { complete: true, id: 'stale', now },
        undefined,
        {
          today: day,
          schedule: { ...historicalSchedule, weekdays: [3, 4] },
          followsToday: false,
        },
      ),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    await repository.habits.setArchived(habit.id, true, day, later);
    await repository.completions.setOccurrence(habit.id, yesterday, {
      complete: true,
      id: 'historical',
      now,
    });
    await expect(
      repository.completions.getOccurrence(habit.id, yesterday),
    ).resolves.toMatchObject({
      id: 'historical',
      scheduledDate: yesterday,
      completedAt: now,
    });
    await expect(
      repository.completions.setOccurrence(habit.id, day, {
        complete: true,
        id: 'archived',
        now,
      }),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    await repository.completions.setOccurrence(habit.id, yesterday, {
      complete: false,
      id: 'historical',
    });
    expect(await repository.completions.list()).toEqual([]);
  });
  it('does not let a second connection undo a replacement occurrence using an old identity', async () => {
    const name = createRecordId();
    const writer = new WorkspaceDatabase(name);
    const stale = new WorkspaceDatabase(name);
    try {
      const first = new WorkspaceRepository(writer);
      const peer = new WorkspaceRepository(stale);
      await first.habits.createWithSchedule(habit, schedule);
      await first.completions.setOccurrence(habit.id, day, {
        complete: true,
        id: 'original',
        now,
      });
      const observed = await peer.completions.getOccurrence(habit.id, day);
      expect(observed?.id).toBe('original');
      await first.completions.setOccurrence(habit.id, day, {
        complete: false,
        id: 'original',
      });
      await first.completions.setOccurrence(habit.id, day, {
        complete: true,
        id: 'replacement',
        now: later,
      });
      await expect(
        peer.completions.setOccurrence(habit.id, day, {
          complete: false,
          id: 'original',
        }),
      ).rejects.toMatchObject({ name: 'ConstraintError' });
      await expect(
        peer.completions.getOccurrence(habit.id, day),
      ).resolves.toMatchObject({ id: 'replacement' });
    } finally {
      writer.close();
      stale.close();
    }
  });
  it('round-trips each lifecycle state and preserves exact schedule and completion evidence', async () => {
    await repository.writePreferences(() => ({
      appearance: 'dark',
      theme: 'emerald',
      language: 'ar',
    }));
    const generation = (await repository.readMetadata()).generation;
    const original = { ...habit, startDate: yesterday };
    await repository.habits.createWithSchedule(
      original,
      { ...schedule, effectiveFrom: yesterday, weekdays: [3, 4] },
      generation,
    );
    await repository.completions.setOccurrence(
      habit.id,
      yesterday,
      { complete: true, id: 'prior', now },
      generation,
    );
    await repository.completions.setOccurrence(
      habit.id,
      day,
      { complete: true, id: 'today', now },
      generation,
    );
    const expectedHistory = await repository.completions.list();
    const destination = new WorkspaceDatabase(createRecordId());
    const restored = new WorkspaceRepository(destination);
    async function roundTrip() {
      const snapshot = await repository.snapshot(later);
      const decoded = await decodeBackupFile(
        await repository.exportBackup(later),
      );
      if (!decoded.ok) throw new Error(decoded.reason);
      expect(decoded.backup.version).toBe(2);
      await restored.replaceWorkspace(decoded.backup);
      expect(await restored.snapshot(later)).toEqual(snapshot);
      expect(await restored.completions.list()).toEqual(expectedHistory);
      return snapshot;
    }

    try {
      await repository.habits.editWithSchedule(
        original,
        {
          name: 'Changed name',
          description: original.description,
          startDate: original.startDate,
        },
        [5],
        'today-schedule',
        day,
        later,
        generation,
      );
      expect((await roundTrip()).schedules).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            id: schedule.id,
            weekdays: [3, 4],
            effectiveTo: day,
          }),
          expect.objectContaining({
            id: 'today-schedule',
            weekdays: [5],
            effectiveFrom: day,
          }),
        ]),
      );
      const active = (await repository.habits.list())[0];
      await repository.habits.setArchived(
        active.id,
        true,
        day,
        later,
        generation,
        active.updatedAt,
      );
      const archived = (await roundTrip()).habits[0];
      expect(archived.archivePeriods).toEqual([{ from: day, until: null }]);
      await repository.habits.setArchived(
        archived.id,
        false,
        tomorrow,
        later,
        generation,
        archived.updatedAt,
      );
      const reopened = (await roundTrip()).habits[0];
      expect(reopened.archivePeriods).toEqual([{ from: day, until: tomorrow }]);
      const tombstone = await repository.habits.deleteForUndo(
        reopened,
        later,
        tomorrow,
        generation,
      );
      expect((await roundTrip()).habits).toEqual([tombstone]);
      const undone = await repository.habits.undoDelete(
        tombstone,
        later,
        generation,
      );
      expect((await roundTrip()).habits).toEqual([undone]);
      expect(undone).toMatchObject({
        id: habit.id,
        status: 'active',
        deletedAt: null,
        deletedLocalDate: null,
      });
      expect(undone.archivePeriods).toEqual(reopened.archivePeriods);
    } finally {
      destination.close();
    }
  });

  it('rejects a stale same-instant schedule edit, lifecycle intent, and tombstone', async () => {
    await repository.habits.createWithSchedule(habit, schedule);
    const generation = (await repository.readMetadata()).generation;
    await repository.habits.editWithSchedule(
      habit,
      { name: habit.name, description: habit.description, startDate: day },
      [4, 5],
      'first-edit',
      day,
      now,
      generation,
    );
    await expect(
      repository.habits.editWithSchedule(
        habit,
        { ...habit, name: 'stale' },
        [4],
        'stale',
        day,
        now,
        generation,
      ),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    await expect(
      repository.habits.setArchived(
        habit.id,
        true,
        day,
        now,
        generation,
        habit.updatedAt,
      ),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    await expect(
      repository.habits.deleteForUndo(habit, now, day, generation),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    const current = (await repository.habits.list())[0];
    const deleted = await repository.habits.deleteForUndo(
      current,
      now,
      day,
      generation,
    );
    const active = await repository.habits.undoDelete(deleted, now, generation);
    const newer = await repository.habits.deleteForUndo(
      active,
      now,
      day,
      generation,
    );
    await expect(
      repository.habits.undoDelete(deleted, now, generation),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    expect(await repository.habits.list({ includeDeleted: true })).toEqual([
      newer,
    ]);
    await expect(
      repository.completions.setOccurrence(
        habit.id,
        day,
        { complete: true, id: 'late', now },
        generation,
      ),
    ).rejects.toMatchObject({ name: 'ConstraintError' });
    await repository.replaceWorkspace(null);
    await expect(
      repository.habits.undoDelete(newer, now, generation),
    ).rejects.toThrow('Workspace changed');
    expect(await repository.habits.list({ includeDeleted: true })).toEqual([]);
  });

  it('serializes archive against a competing completion and retains previously committed history', async () => {
    await repository.habits.createWithSchedule(habit, schedule);
    const generation = (await repository.readMetadata()).generation;
    await repository.completions.setOccurrence(
      habit.id,
      day,
      { complete: true, id: 'before-archive', now },
      generation,
    );
    const archive = repository.habits.setArchived(
      habit.id,
      true,
      day,
      now,
      generation,
      habit.updatedAt,
    );
    const correction = repository.completions.setOccurrence(
      habit.id,
      day,
      { complete: false, id: 'before-archive' },
      generation,
    );
    const [first, second] = await Promise.allSettled([archive, correction]);
    expect(first.status).toBe('fulfilled');
    expect(second).toMatchObject({
      status: 'rejected',
      reason: { name: 'ConstraintError' },
    });
    expect(
      await repository.completions.getOccurrence(habit.id, day),
    ).toMatchObject({ id: 'before-archive' });
  });
});
