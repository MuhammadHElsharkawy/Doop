import { toIsoInstant, type LocalDate } from '../clock/local-date';
import { createRecordId } from '../domain/record-id';
import type { Habit, HabitCompletion } from '../domain/workspace-records';
import type { Head } from './candidate-layout';
import type { DevelopmentTransaction } from './development-workspace';
import {
  habitRuleEligible,
  habitRuleOn,
  type HabitEpoch,
  type HabitPortableAccess,
  type HabitRule,
  type HabitTotal,
} from './habit-activity';
import { convertHabitQuantity, quantity } from './quantity';

const conflict = () =>
  new DOMException(
    'Habit or its history changed. Review and retry.',
    'ConstraintError',
  );

export function habitStorage(
  tx: DevelopmentTransaction,
  head: Head,
  orderChanged: (order: Head['data']['habitOrder']) => void,
): HabitPortableAccess {
  const store = (name: string) => tx.objectStore(name);
  const all = async <T>(name: string) =>
    (await store(name).getAll()).map(({ value }) => value as T);
  const rules = () => all<HabitRule>('habitRules');
  const totals = () => all<HabitTotal>('habitDayTotals');
  const revision = head.data.workspace.sourceRevision + 1;
  const epoch = async (id: string) =>
    (await store('habitHistoryEpochs').get(id))?.value as
      HabitEpoch | undefined;
  const atDate = (id: string, date: LocalDate, generation: number) =>
    store('habitDayTotals').index('occurrence').get([id, date, generation]);
  const binary = (id: string, date: LocalDate) =>
    store('completions').index('occurrence').get([id, date]);
  return {
    rules,
    async history() {
      const [habitRules, habitDayTotals, habitHistoryEpochs, habitIcons] =
        await Promise.all([
          rules(),
          totals(),
          all<HabitEpoch>('habitHistoryEpochs'),
          all<
            Awaited<
              ReturnType<HabitPortableAccess['history']>
            >['habitIcons'][number]
          >('habitIcons'),
        ]);
      return {
        habitRules,
        habitDayTotals,
        habitHistoryEpochs,
        habitIcons,
        habitOrder: head.data.habitOrder,
      };
    },
    async configure(id, config, date) {
      const { icon, unitReset, ...fields } = config;
      const history = (await rules()).filter((rule) => rule.habitId === id);
      const current = habitRuleOn(history, date);
      const before = current?.schedule;
      const after = fields.schedule;
      const sameSchedule =
        before?.kind === after.kind &&
        (after.kind === 'daily' ||
          (after.kind === 'weekdays' &&
            before.kind === 'weekdays' &&
            before.days.length === after.days.length &&
            before.days.every((day) => after.days.includes(day))) ||
          (after.kind === 'flexible-weekly' &&
            before.kind === 'flexible-weekly' &&
            before.days === after.days));
      const equivalent =
        current?.kind === fields.kind &&
        sameSchedule &&
        current?.target?.value === fields.target?.value &&
        current?.target?.unit.id === fields.target?.unit.id &&
        current?.target?.unit.label === fields.target?.unit.label;
      await store('habitIcons').put(
        { value: { habitId: id, revision, iconKey: icon } },
        id,
      );
      if (equivalent) return;
      const total = (await atDate(id, date, (await epoch(id))?.epoch ?? 0))
        ?.value as HabitTotal | undefined;
      const beforeTarget = current?.target;
      const afterTarget = fields.target;
      const unitChanged =
        beforeTarget &&
        afterTarget &&
        beforeTarget.unit.id !== afterTarget.unit.id;
      const converted = unitChanged
        ? convertHabitQuantity(
            total?.total ?? 0,
            beforeTarget.unit.label,
            afterTarget.unit.label,
          )
        : total?.total;
      if (
        unitChanged &&
        converted === undefined &&
        (!unitReset || unitReset.totalRevision !== total?.revision)
      )
        throw conflict();
      const idForRule = createRecordId();
      const rule: HabitRule = {
        ...fields,
        id: idForRule,
        habitId: id,
        from: date,
        until: null,
        revision,
      };
      if (current && current.from < date)
        await store('habitRules').put(
          { value: { ...current, until: date } },
          current.id,
        );
      for (const previous of history.filter((row) => row.from >= date))
        await store('habitRules').delete(previous.id);
      await store('habitRules').add({ value: rule }, rule.id);
      if (total) {
        const previousUnits =
          unitChanged && total.total > 0
            ? [
                ...(total.previousUnits ?? []),
                { total: total.total, target: beforeTarget },
              ]
            : total.previousUnits;
        if (fields.kind === 'measurable' || previousUnits?.length)
          await store('habitDayTotals').put(
            {
              value: {
                ...total,
                ruleId: rule.id,
                total: fields.kind === 'measurable' ? (converted ?? 0) : 0,
                ...(previousUnits ? { previousUnits } : {}),
              },
            },
            total.id,
          );
        else await store('habitDayTotals').delete(total.id);
      }
      if ((current?.kind ?? 'binary') !== fields.kind) {
        const row = (await binary(id, date))?.value as
          HabitCompletion | undefined;
        if (row) await store('completions').delete(row.id);
      }
    },
    async log(
      observed,
      selectedRule,
      date,
      today,
      value,
      add,
      expectedEpoch,
      expectedHabit,
      operationId,
    ) {
      const id = selectedRule.habitId;
      const habit = (await store('habits').get(id))?.value as Habit | undefined;
      const rule = (await store('habitRules').get(selectedRule.id))?.value as
        HabitRule | undefined;
      const cutoff = await epoch(id);
      const receiptKey =
        'receipt:habit-progress:' + JSON.stringify(id) + ':' + operationId;
      const intent = JSON.stringify([
        head.generation,
        id,
        expectedEpoch,
        date,
        value,
        add,
      ]);
      const receipt = await store('deviceLocal').get(receiptKey);
      if (receipt !== undefined) {
        if (receipt === intent && expectedEpoch === (cutoff?.epoch ?? 0))
          return;
        throw conflict();
      }
      const current = (await atDate(id, date, cutoff?.epoch ?? 0))?.value as
        HabitTotal | undefined;
      const total = (add ? (current?.total ?? 0) : 0) + value;
      if (
        !habit ||
        habit.deletedAt !== null ||
        habit.updatedAt !== expectedHabit ||
        !rule ||
        rule.revision !== selectedRule.revision ||
        !rule.target ||
        rule.from > date ||
        (rule.until !== null && date >= rule.until) ||
        date > today ||
        !habitRuleEligible(habit, rule, date, cutoff) ||
        expectedEpoch !== (cutoff?.epoch ?? 0) ||
        (!add && current?.revision !== observed?.revision) ||
        !quantity(value) ||
        !quantity(total) ||
        (add && value === 0) ||
        (await binary(id, date))
      )
        throw conflict();
      const row: HabitTotal = {
        id: current?.id ?? createRecordId(),
        habitId: id,
        date,
        ruleId: rule.id,
        epoch: cutoff?.epoch ?? 0,
        total,
        revision,
        ...(current?.previousUnits
          ? { previousUnits: current.previousUnits }
          : {}),
      };
      await store('habitDayTotals').put({ value: row }, row.id);
      await store('deviceLocal').add(intent, receiptKey);
    },
    async clearHistory(original, date, now) {
      const habit = (await store('habits').get(original.id))?.value as
        Habit | undefined;
      if (
        !habit ||
        habit.deletedAt !== null ||
        habit.updatedAt !== original.updatedAt ||
        date < habit.startDate
      )
        throw conflict();
      for (const row of (await totals()).filter(
        ({ habitId }) => habitId === habit.id,
      ))
        await store('habitDayTotals').delete(row.id);
      for (const row of (await all<HabitCompletion>('completions')).filter(
        ({ habitId }) => habitId === habit.id,
      ))
        await store('completions').delete(row.id);
      const prefix = 'receipt:habit-progress:' + JSON.stringify(habit.id) + ':';
      await store('deviceLocal').delete(
        IDBKeyRange.bound(prefix, prefix + '\uffff'),
      );
      const latest = await epoch(habit.id);
      const nextEpoch: HabitEpoch = {
        habitId: habit.id,
        epoch: (latest?.epoch ?? 0) + 1,
        trackingFrom: date,
        clearedAt: now,
      };
      await store('habitHistoryEpochs').put({ value: nextEpoch }, habit.id);
      const updatedAt = toIsoInstant(
        new Date(Math.max(Date.parse(now), Date.parse(habit.updatedAt) + 1)),
      );
      await store('habits').put(
        { value: { ...habit, startDate: date, updatedAt } },
        habit.id,
      );
    },
    async reorder(baseline, ids, id, neighbor) {
      const order = head.data.habitOrder;
      const memberIds = (await all<Habit>('habits'))
        .filter((habit) => !habit.deletedAt)
        .map((habit) => habit.id);
      if (
        baseline?.revision !== order?.revision ||
        new Set(ids).size !== memberIds.length ||
        ids.length !== memberIds.length ||
        !memberIds.every((key) => ids.includes(key)) ||
        (order && !order.ids.every((key, index) => ids[index] === key))
      )
        throw conflict();
      const from = ids.indexOf(id);
      const to = ids.indexOf(neighbor);
      if (from < 0 || to < 0 || from === to) throw conflict();
      const reordered = [...ids];
      [reordered[from], reordered[to]] = [reordered[to], reordered[from]];
      orderChanged({ revision, ids: reordered });
    },
  };
}
