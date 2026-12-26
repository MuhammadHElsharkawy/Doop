import type { LocalDate } from '../clock/local-date';
import type { Mixed } from '../workspace-v6/mixed-contract';

export type DurationGoal = Mixed['extensions']['durationGoals'][number];
export type GoalPreference = Pick<DurationGoal, 'enabled' | 'targetMinutes'>;
export const defaultDurationGoal: GoalPreference = {
  enabled: true,
  targetMinutes: 120,
};

export function goalOn(goals: readonly DurationGoal[], date: LocalDate) {
  return goals.find(
    ({ from, until }) => from <= date && (until === null || date < until),
  );
}

export function validGoalMinutes(minutes: number) {
  return (
    Number.isInteger(minutes) &&
    minutes >= 15 &&
    minutes <= 720 &&
    minutes % 15 === 0
  );
}
