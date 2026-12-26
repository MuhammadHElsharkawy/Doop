export const appearances = ['light', 'dark', 'system'] as const;
// Kept in the persisted preference and backup contracts for older workspaces.
export const themes = [
  'emerald',
  'slate',
  'indigo',
  'teal',
  'rose',
  'amber',
] as const;
export const languages = ['en', 'ar'] as const;

export interface Preferences {
  appearance: (typeof appearances)[number];
  theme: (typeof themes)[number];
  language: (typeof languages)[number];
}

export const defaultPreferences: Preferences = {
  appearance: 'system',
  theme: 'emerald',
  language: 'en',
};
