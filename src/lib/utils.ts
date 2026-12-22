import type { Citation } from '@/types';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function generateId(): string {
  return crypto.randomUUID();
}

export function formatDuration(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
}

export function formatTimestamp(ts: number): string {
  return new Date(ts).toLocaleString();
}

// A reference added by the participant. Its number follows the highest in the
// section, so removing one never makes two references share a number.
export function newCitation(existing: Citation[], text: string, url?: string): Citation {
  const index = existing.reduce((max, c) => Math.max(max, c.index), -1) + 1;
  return { id: `new-${Date.now()}`, index, text, url };
}
