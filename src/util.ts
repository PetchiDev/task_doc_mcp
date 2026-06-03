import { randomUUID } from "node:crypto";

export function truncate(text: string, max: number): string {
  if (max <= 0 || text.length <= max) return text;
  return `${text.slice(0, max - 3)}...`;
}

/** Truncate while keeping original line breaks (for Google Doc append). */
export function truncatePreserve(text: string, max: number): string {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  return truncate(normalized, max);
}

export function newId(): string {
  return randomUUID();
}

export function compactOneLine(text: string, maxLen = 200): string {
  const one = text.replace(/\s+/g, " ").trim();
  return truncate(one, maxLen);
}
