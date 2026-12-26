import {
  computed,
  DestroyRef,
  DOCUMENT,
  effect,
  inject,
  Injectable,
  signal,
  untracked,
} from '@angular/core';
import { LocalCalendarService } from '../../../core/clock/local-calendar.service';
import {
  toIsoInstant,
  toLocalDate,
  type LocalDate,
} from '../../../core/clock/local-date';
import {
  habitActivityOn,
  scheduleOn,
  weekdayOf,
} from '../../../core/domain/habit-history';
import { createRecordId } from '../../../core/domain/record-id';
import type {
  Habit,
  HabitCompletion,
  HabitSchedule,
} from '../../../core/domain/workspace-records';
import { PersistenceService } from '../../../core/persistence/persistence.service';
import type { HabitDraft } from '../domain/habit-rules';

import { FocusTimerService } from '../../focus/application/focus-timer.service';
import {
  habitIcons,
  habitRuleOn,
  habitRuleEligible,
  habitDayCredit,
  habitWeek,
  habitWeeklyTarget,
  type HabitRule,
  type HabitTotal,
  type HabitEpoch,
  type HabitIcon,
  type HabitPortable,
} from '../../../core/workspace-v6/habit-activity';

export interface ScheduledHabit {
  rule?: HabitRule;
  total?: HabitTotal;
  epoch?: HabitEpoch;
  done: boolean;
  weekly?: { count: number; target: number | null };
  habit: Habit;
  completion: HabitCompletion | undefined;
  schedule: HabitSchedule;
}

export interface HabitHistory {
  rules?: HabitRule[];
  totals?: HabitTotal[];
  epoch?: HabitEpoch;
  icon?: HabitIcon;
  unavailableIconKey?: string;
  habit: Habit;
  schedules: HabitSchedule[];
  completions: HabitCompletion[];
}

@Injectable({ providedIn: 'root' })
export class HabitsService {
  private readonly persistence = inject(PersistenceService);
  private readonly repository = this.persistence.repositories.habits;
  private readonly document = inject(DOCUMENT);
  private readonly records = signal<HabitHistory[]>([]);
  private readonly order = signal<HabitPortable['habitOrder']>(null);
  readonly weekStart = computed(() => this.timer.settings().weekStartsOn ?? 6);
  private readonly timer = inject(FocusTimerService);
  private readonly completions = signal<HabitCompletion[]>([]);
  private readonly state = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly running = signal(false);
  private readonly calendar = inject(LocalCalendarService);
  private request = 0;
  private readonly channel =
    typeof BroadcastChannel === 'undefined'
      ? null
      : this.persistence.workspaceChannel('habits');
  private refreshQueued = false;
  private readonly revision = signal(0);
  readonly changes = this.revision.asReadonly();
  private loadedGeneration: number | null = null;
  private readonly rowGenerations = new WeakMap<Habit, number>();

  readonly status = this.state.asReadonly();
  readonly busy = this.running.asReadonly();
  readonly today = this.calendar.today;
  readonly active = computed(() =>
    this.records().filter(
      ({ habit }) => habit.deletedAt === null && habit.status === 'active',
    ),
  );
  readonly archived = computed(() =>
    this.records().filter(
      ({ habit }) => habit.deletedAt === null && habit.status === 'archived',
    ),
  );
  readonly history = computed(() =>
    this.completions()
      .filter(({ scheduledDate }) => scheduledDate <= this.today())
      .sort(
        (a, b) =>
          b.scheduledDate.localeCompare(a.scheduledDate) ||
          b.completedAt.localeCompare(a.completedAt),
      ),
  );
  readonly scheduled = computed(() => this.scheduledOn(this.today()));

  historyFor(id: string): HabitHistory | undefined {
    return this.records().find(
      ({ habit }) => habit.id === id && habit.deletedAt === null,
    );
  }

  occurrence(
    history: HabitHistory,
    date: LocalDate,
  ): ScheduledHabit | undefined {
    const row = this.day(history, date);
    if (row?.rule?.schedule.kind === 'flexible-weekly') {
      const dates = habitWeek(date, this.weekStart());
      row.weekly = {
        count: dates.filter((day) => {
          const observed =
            day <= this.today() ? this.day(history, day) : undefined;
          return (
            observed?.rule?.schedule.kind === 'flexible-weekly' && observed.done
          );
        }).length,
        target: habitWeeklyTarget(history.rules ?? [], dates, this.today()),
      };
    }
    return row;
  }

  day(
    { habit, schedules, completions, rules, totals, epoch }: HabitHistory,
    date: LocalDate,
  ): ScheduledHabit | undefined {
    const schedule = scheduleOn(schedules, date);
    const rule = habitRuleOn(rules ?? [], date);
    if (
      habit.deletedAt !== null ||
      habitActivityOn(habit, date) !== 'active' ||
      !schedule ||
      (rule
        ? !habitRuleEligible(habit, rule, date, epoch)
        : !schedule.weekdays.includes(weekdayOf(date)))
    )
      return undefined;
    const completion = completions.find((row) => row.scheduledDate === date);
    const total = totals?.find((row) => row.date === date);
    return {
      habit,
      schedule,
      rule,
      completion,
      total,
      epoch,
      done: habitDayCredit(rule, total?.total ?? 0, !!completion) === 1,
    };
  }

  scheduledOn(date: LocalDate): ScheduledHabit[] {
    return this.records().flatMap(
      (history) => this.occurrence(history, date) ?? [],
    );
  }

  readonly todayTotals = computed(() => {
    const rows = this.scheduled();
    return {
      total: rows.length,
      completed: rows.filter((row) => row.done).length,
    };
  });

  constructor() {
    effect(() => {
      if (!this.persistence.replacementRevision()) return;
      untracked(() => {
        this.state.set('loading');
        void this.load();
      });
    });
    effect(() => {
      if (
        this.persistence.status() === 'ready' &&
        untracked(this.state) === 'error'
      )
        void this.load();
    });
    const onVisible = () => {
      if (this.document.visibilityState !== 'visible') return;
      if (!this.busy()) void this.load();
    };
    if (this.channel)
      this.channel.onmessage = () => {
        this.revision.update((revision) => revision + 1);
        if (this.busy()) this.refreshQueued = true;
        else void this.load();
      };
    this.document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      this.channel?.close();
      this.document.removeEventListener('visibilitychange', onVisible);
    });
    void this.load();
  }

  async retry(): Promise<void> {
    if (this.busy()) return;
    await this.persistence.retry();
    if (!this.busy()) await this.load();
  }

  private async load(): Promise<void> {
    const request = ++this.request;
    if (this.status() !== 'ready') this.state.set('loading');
    try {
      const { generation } = await this.persistence.refreshMetadata();
      const { habits, schedules, completions, portable } =
        await this.repository.readHistory();
      if (request !== this.request) return;
      this.loadedGeneration = generation;
      for (const habit of habits) this.rowGenerations.set(habit, generation);
      habits.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      const records = new Map(
        habits.map((habit): [string, HabitHistory] => [
          habit.id,
          { habit, schedules: [], completions: [], rules: [], totals: [] },
        ]),
      );
      for (const row of schedules)
        records.get(row.habitId)?.schedules.push(row);
      for (const row of completions)
        records.get(row.habitId)?.completions.push(row);
      for (const rule of portable?.habitRules ?? [])
        records.get(rule.habitId)?.rules?.push(rule);
      for (const total of portable?.habitDayTotals ?? [])
        records.get(total.habitId)?.totals?.push(total);
      for (const epoch of portable?.habitHistoryEpochs ?? []) {
        const history = records.get(epoch.habitId);
        if (history) history.epoch = epoch;
      }
      for (const icon of portable?.habitIcons ?? []) {
        const history = records.get(icon.habitId);
        if (history) {
          history.icon = habitIcons.find((value) => value === icon.iconKey);
          if (!history.icon) history.unavailableIconKey = icon.iconKey;
        }
      }
      this.order.set(portable?.habitOrder ?? null);
      const positions = new Map(
        portable?.habitOrder?.ids.map((id, index) => [id, index]),
      );
      this.records.set(
        [...records.values()].sort(
          (a, b) =>
            (positions.get(a.habit.id) ?? Number.MAX_SAFE_INTEGER) -
            (positions.get(b.habit.id) ?? Number.MAX_SAFE_INTEGER),
        ),
      );
      this.completions.set(completions);
      this.state.set('ready');
    } catch {
      if (request === this.request) this.state.set('error');
    }
  }

  generationFor(habit?: Habit | null): number | null {
    return habit
      ? (this.rowGenerations.get(habit) ?? null)
      : this.loadedGeneration;
  }

  save(
    draft: HabitDraft,
    original: Habit | null,
    id: string,
    scheduleId: string,
    expected: number | null,
  ): Promise<void> {
    return this.mutate(async (generation) => {
      const date = new Date();
      const now = toIsoInstant(date);
      const { weekdays, configuration, ...details } = draft;
      if (original) {
        this.calendar.refresh(date);
        await this.repository.editWithSchedule(
          original,
          details,
          weekdays,
          scheduleId,
          toLocalDate(date),
          now,
          generation,
          configuration,
        );
      } else {
        await this.repository.createWithSchedule(
          {
            ...details,
            id,
            status: 'active',
            archivedAt: null,
            archivePeriods: [],
            createdAt: now,
            updatedAt: now,
            deletedAt: null,
            deletedLocalDate: null,
          },
          {
            id: scheduleId,
            habitId: id,
            weekdays,
            effectiveFrom: details.startDate,
            effectiveTo: null,
            createdAt: now,
          },
          generation,
          configuration,
        );
      }
    }, expected);
  }

  toggle(
    { habit, completion, schedule }: ScheduledHabit,
    shownDate: LocalDate,
    followsToday: boolean,
  ): Promise<void> {
    return this.mutate(async (generation) => {
      const now = new Date();
      const today = toLocalDate(now);
      if (shownDate > today || (followsToday && shownDate !== today)) {
        this.calendar.refresh(now);
        throw new DOMException('The local day changed', 'ConstraintError');
      }
      await this.persistence.repositories.completions.setOccurrence(
        habit.id,
        shownDate,
        completion
          ? { complete: false, id: completion.id }
          : { complete: true, id: createRecordId(), now: toIsoInstant(now) },
        generation,
        { today, schedule, followsToday, updatedAt: habit.updatedAt },
      );
    }, this.generationFor(habit));
  }

  log(
    row: ScheduledHabit,
    day: LocalDate,
    amount: number,
    add: boolean,
    operationId: string,
  ): Promise<void> {
    const rule = row.rule;
    if (!rule?.target) throw new Error('Expected measurable habit');
    return this.mutate(
      (generation) =>
        this.repository.changeTracking('log', generation, [
          row.total,
          rule,
          day,
          toLocalDate(new Date()),
          amount,
          add,
          row.epoch?.epoch ?? 0,
          row.habit.updatedAt,
          operationId,
        ]),
      this.generationFor(row.habit),
    );
  }

  clearHistory(habit: Habit): Promise<void> {
    return this.mutate((generation) => {
      const now = new Date();
      return this.repository.changeTracking('clearHistory', generation, [
        habit,
        toLocalDate(now),
        toIsoInstant(now),
      ]);
    }, this.generationFor(habit));
  }

  move(habit: Habit, neighbor: Habit): Promise<void> {
    const ids = this.records()
      .filter((row) => !row.habit.deletedAt)
      .map((row) => row.habit.id);
    return this.mutate(
      (generation) =>
        this.repository.changeTracking('reorder', generation, [
          this.order(),
          ids,
          habit.id,
          neighbor.id,
        ]),
      this.generationFor(habit),
    );
  }

  archive(habit: Habit, archived: boolean): Promise<void> {
    return this.mutate((generation) => {
      const now = new Date();
      return this.repository.setArchived(
        habit.id,
        archived,
        toLocalDate(now),
        toIsoInstant(now),
        generation,
        habit.updatedAt,
      );
    }, this.generationFor(habit));
  }

  remove(habit: Habit): Promise<Habit> {
    return this.mutate(async (generation) => {
      const now = new Date();
      const tombstone = await this.repository.deleteForUndo(
        habit,
        toIsoInstant(now),
        toLocalDate(now),
        generation,
      );
      this.rowGenerations.set(tombstone, generation);
      return tombstone;
    }, this.generationFor(habit));
  }

  undoDelete(tombstone: Habit): Promise<Habit> {
    return this.mutate(
      (generation) =>
        this.repository.undoDelete(
          tombstone,
          toIsoInstant(new Date()),
          generation,
        ),
      this.generationFor(tombstone),
    );
  }

  private async mutate<T>(
    operation: (generation: number) => Promise<T>,
    generation: number | null,
  ): Promise<T> {
    if (generation === null || this.busy() || this.status() !== 'ready')
      throw new Error('Habit storage is not ready');
    ++this.request;
    this.running.set(true);
    try {
      const result = await operation(generation);
      this.revision.update((revision) => revision + 1);
      this.channel?.postMessage('changed');
      await this.load();
      return result;
    } catch (error) {
      if (error instanceof DOMException && error.name === 'ConstraintError')
        await this.load();
      throw error;
    } finally {
      this.running.set(false);
      if (this.refreshQueued) {
        this.refreshQueued = false;
        void this.load();
      }
    }
  }
}
