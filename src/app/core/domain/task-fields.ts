import type { Task } from './workspace-records';

export const descriptionLimit = 4_096;
export const tagLimit = 32;
export const tagLength = 64;

export function parseDescription(raw: string): string | null | undefined {
  const value = raw.trim();
  return value.length > descriptionLimit ? undefined : value || null;
}

export function validTaskTags(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= tagLimit &&
    new Set(value).size === value.length &&
    value.every(
      (tag) =>
        typeof tag === 'string' &&
        tag.trim() === tag &&
        tag.length > 0 &&
        tag.length <= tagLength,
    )
  );
}

export function parseTags(raw: string): string[] | undefined {
  const tags = [
    ...new Set(
      raw
        .split(/\r?\n/)
        .map((tag) => tag.trim())
        .filter(Boolean),
    ),
  ];
  return validTaskTags(tags) ? tags : undefined;
}

export function sameTaskValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    const left = a ?? [];
    const right = b ?? [];
    if (!Array.isArray(left) || !Array.isArray(right)) return false;
    return (
      left.length === right.length &&
      left.every((value, index) => value === right[index])
    );
  }
  return (a ?? null) === (b ?? null);
}

export function taskValueInput(value: Task[keyof Task] | undefined): string {
  return Array.isArray(value) ? value.join('\n') : String(value ?? '');
}
