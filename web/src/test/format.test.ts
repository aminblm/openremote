import { describe, expect, it } from 'vitest';
import { formatRelativeDate } from '../lib/format';

describe('formatRelativeDate', () => {
  const now = new Date('2026-01-15T12:00:00.000Z');

  it('formats recent dates compactly', () => {
    expect(formatRelativeDate('2026-01-15T11:59:30.000Z', now)).toBe('just now');
    expect(formatRelativeDate('2026-01-15T11:55:00.000Z', now)).toBe('5m ago');
    expect(formatRelativeDate('2026-01-15T09:00:00.000Z', now)).toBe('3h ago');
    expect(formatRelativeDate('2026-01-13T12:00:00.000Z', now)).toBe('2d ago');
    expect(formatRelativeDate('2025-12-25T12:00:00.000Z', now)).toBe('3w ago');
    expect(formatRelativeDate('2026-01-15T12:05:00.000Z', now)).toBe('in 5m');
    expect(formatRelativeDate('2026-01-20T12:00:00.000Z', now)).toBe('in 5d');
  });

  it('handles missing and invalid values', () => {
    expect(formatRelativeDate(null, now)).toBe('—');
    expect(formatRelativeDate(undefined, now)).toBe('—');
    expect(formatRelativeDate('not-a-date', now)).toBe('—');
  });
});
