/** Monthly bucketing helpers for dashboard widgets. */

import { type DemoRecord } from '../types';

export const num = (value: unknown): number => {
  const n = typeof value === 'number' ? value : Number(value ?? 0);
  // NaN/Infinity from a malformed record must not poison a
  // whole widget's series.
  return Number.isFinite(n) ? n : 0;
};

export function monthLabels(count = 12): string[] {
  const labels: string[] = [];
  const now = new Date();
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    labels.push(d.toLocaleString('en-US', { month: 'short', year: 'numeric' }));
  }
  return labels;
}

export function byMonth(
  records: DemoRecord[],
  dateField: string,
  count = 12,
  yearOffset = 0,
): number[] {
  const now = new Date();
  const buckets = new Array<number>(count).fill(0);
  for (const record of records) {
    const raw = record[dateField];
    if (!raw) continue;
    const date = new Date(String(raw));
    if (Number.isNaN(date.getTime())) continue;
    const monthsAgo =
      (now.getFullYear() - yearOffset - date.getFullYear()) * 12 +
      (now.getMonth() - date.getMonth());
    if (monthsAgo >= 0 && monthsAgo < count) {
      buckets[count - 1 - monthsAgo] += 1;
    }
  }
  return buckets;
}

/** Monthly sums of a numeric field, aligned with monthLabels(). */
export function sumByMonth(
  records: DemoRecord[],
  dateField: string,
  valueField: string,
  count = 12,
): number[] {
  const now = new Date();
  const buckets = new Array<number>(count).fill(0);
  for (const record of records) {
    const raw = record[dateField];
    if (!raw) continue;
    const date = new Date(String(raw));
    if (Number.isNaN(date.getTime())) continue;
    const monthsAgo =
      (now.getFullYear() - date.getFullYear()) * 12 + (now.getMonth() - date.getMonth());
    if (monthsAgo >= 0 && monthsAgo < count) {
      buckets[count - 1 - monthsAgo] += num(record[valueField]);
    }
  }
  return buckets.map((v) => Math.round(v));
}
