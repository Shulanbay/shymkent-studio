import type { Lang } from '@/lib/booking-dates';

/** Translation with {placeholders}. */
export type Translate = (key: string, vars?: Record<string, string | number>) => string;

export type { Lang };
