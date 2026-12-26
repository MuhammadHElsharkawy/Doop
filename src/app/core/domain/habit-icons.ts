export const habitIconGroups = [
  {
    id: 'health',
    icons: [
      'walk',
      'stretch',
      'run',
      'bike',
      'weights',
      'swim',
      'pulse',
      'sleep',
    ],
  },
  {
    id: 'learning',
    icons: [
      'book',
      'study',
      'writing',
      'computer',
      'language',
      'checklist',
      'deep-work',
      'ideas',
    ],
  },
  {
    id: 'nutrition',
    icons: [
      'water',
      'fruit',
      'vegetables',
      'meal',
      'cooking',
      'breakfast',
      'coffee',
      'milk',
    ],
  },
  {
    id: 'mind',
    icons: [
      'meditation',
      'prayer',
      'mosque',
      'faith',
      'journal',
      'breath',
      'peace',
      'moon',
    ],
  },
  {
    id: 'care',
    icons: [
      'teeth',
      'shower',
      'hands',
      'medicine',
      'skin',
      'hair',
      'eyes',
      'health-check',
    ],
  },
  {
    id: 'lifestyle',
    icons: [
      'leaf',
      'music',
      'art',
      'camera',
      'garden',
      'cleaning',
      'games',
      'craft',
    ],
  },
  {
    id: 'social',
    icons: [
      'speech',
      'phone',
      'family',
      'friends',
      'gift',
      'kindness',
      'love',
      'letter',
    ],
  },
  {
    id: 'general',
    icons: [
      'star',
      'goal',
      'flag',
      'calendar',
      'clock',
      'home',
      'savings',
      'travel',
    ],
  },
] as const;

export const habitIcons = [
  'circle',
  ...habitIconGroups.map((group) => group.icons).flat(),
] as const;
export type HabitIcon = (typeof habitIcons)[number];

// Backup v3 can carry newer bundled IDs. Only registered keys reach SVG references.
export function isStoredHabitIcon(value: unknown): value is string {
  return (
    typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(value)
  );
}
