import { describe, expect, it } from 'vitest';
import { mixedWorkspace } from '../../../../e2e/portable-v3/fixture';
import { defaultFocusSettings } from '../../features/focus/domain/focus-settings';
import { resolveMerge, reviewMerge } from './merge-plan';

describe('Backup v3 merge review', () => {
  it('retains current settings and cycle, imports unique records, and treats repetition as a no-op', () => {
    const current = mixedWorkspace();
    const incoming = mixedWorkspace(1);
    incoming.base.settings.preferences.appearance = 'dark';
    incoming.extensions.focusCycle = {
      completedFocusSessions: 3,
      pendingBreak: null,
    };
    const first = resolveMerge(
      reviewMerge(current, incoming),
      new Map(),
      new Set(),
      defaultFocusSettings,
      false,
    );
    expect(first.changed).toBe(true);
    expect(first.model.base.settings.preferences).toEqual(
      current.base.settings.preferences,
    );
    expect(first.model.extensions.focusCycle).toEqual(
      current.extensions.focusCycle,
    );
    expect(first.model.base.tasks).toContainEqual(incoming.base.tasks.at(-1));
    expect(first.model.extensions.taskCompletionEvents).toHaveLength(
      current.extensions.taskCompletionEvents.length,
    );
    expect(
      resolveMerge(
        reviewMerge(first.model, incoming),
        new Map(),
        new Set(),
        defaultFocusSettings,
        false,
      ).changed,
    ).toBe(false);
  });

  it('requires an explicit conflict choice and permits an individual preference selection', () => {
    const current = mixedWorkspace();
    const incoming = mixedWorkspace();
    incoming.base.tasks[1].title = 'Conflict to review';
    incoming.base.settings.preferences.appearance = 'dark';
    const review = reviewMerge(current, incoming);
    expect(review.choices).toHaveLength(1);
    expect(() =>
      resolveMerge(review, new Map(), new Set(), defaultFocusSettings, false),
    ).toThrow('unresolved-conflicts');
    const { model } = resolveMerge(
      review,
      new Map([[review.choices[0].id, 'keep']]),
      new Set(['appearance']),
      defaultFocusSettings,
      false,
    );
    expect(
      model.base.tasks.find(({ id }) => id === current.base.tasks[1].id)?.title,
    ).toBe(current.base.tasks[1].title);
    expect(model.base.settings.preferences.appearance).toBe('dark');
  });

  it('requires deliberate recovery when a backup lacks proof of the current clear boundary', () => {
    const current = mixedWorkspace();
    const incoming = mixedWorkspace(1);
    current.workspace.clearedThrough = current.workspace.sourceRevision;
    incoming.workspace.sourceRevision = current.workspace.sourceRevision + 20;
    const review = reviewMerge(current, incoming);
    expect(review.protectedHistory).toBe(true);
    expect(
      resolveMerge(review, new Map(), new Set(), defaultFocusSettings, false)
        .model.base.tasks,
    ).not.toContainEqual(incoming.base.tasks.at(-1));
    expect(
      resolveMerge(
        reviewMerge(current, incoming, true),
        new Map(),
        new Set(),
        defaultFocusSettings,
        true,
      ).model.base.tasks,
    ).toContainEqual(incoming.base.tasks.at(-1));
  });
});
