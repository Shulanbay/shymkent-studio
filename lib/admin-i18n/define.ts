// Translation entries keep the three languages of one text side by side, so a
// missing translation is visible in review. English is required (it is the
// fallback); a missing Russian or Kazakh text falls back to English.

export interface Entry {
  en: string;
  ru?: string;
  kk?: string;
}

export function defineMessages<const T extends Record<string, Entry>>(messages: T): T {
  return messages;
}
