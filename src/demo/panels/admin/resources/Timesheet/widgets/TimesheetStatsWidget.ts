/** TimesheetStats header widget, bound to the filtered query. */

import { num } from '../../shared/projects';
import {
  type DemoRecord,
  type ResourceDef,
} from '../../../../../types';
import { type StatDef } from 'filament-ui-react/components/widgets';

export function TimesheetStatsWidget(records: DemoRecord[]): StatDef[] {
  const now = new Date();
  // Current week start–end; week start day not specified in spec —
  // Monday assumed (Laravel startOfWeek default). TODO-VERIFY.
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const weekHours = records
    .filter((r) => {
      const date = String(r.date ?? '').slice(0, 10);
      return date >= iso(monday) && date <= iso(sunday);
    })
    .reduce((sum, r) => sum + num(r.hours), 0);
  const billablePercent =
    records.length === 0
      ? 0
      : Math.round((records.filter((r) => r.isBillable).length / records.length) * 100);
  return [
    { label: 'Hours This Week', value: weekHours.toFixed(1), color: 'success' },
    { label: 'Billable %', value: `${billablePercent}%`, color: 'info' },
    {
      label: 'Total Entries',
      value: records.length.toLocaleString('en-US'),
      color: 'warning',
    },
    {
      label: 'Total Cost',
      value: `$${Math.round(records.reduce((sum, r) => sum + num(r.totalCost), 0))}`,
      color: 'primary',
    },
  ];
}

/**
 * Server aggregates for the same stats (exact): hours-this-week
 * from an extra stats call ranged to the current Mon–Sun week
 * (intersected with any date-range filter already applied),
 * billable share from the isBillable group.
 */
export const TimesheetStatsQuery: NonNullable<ResourceDef['headerStatsQuery']> = {
  agg: ['count', 'sum:totalCost'],
  groupBy: ['isBillable'],
  extra: [
    {
      key: 'weekHours',
      agg: ['sum:hours'],
      filters: (current) => {
        const now = new Date();
        const monday = new Date(now);
        monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);
        const iso = (d: Date) => d.toISOString().slice(0, 10);
        let from = iso(monday);
        let to = iso(sunday);
        const applied = current.date;
        if (applied && typeof applied === 'object' && !Array.isArray(applied)) {
          const range = applied as { from?: string; to?: string };
          if (range.from && range.from > from) from = range.from;
          if (range.to && range.to < to) to = range.to;
        }
        return from <= to ? { date: { from, to } } : null;
      },
    },
  ],
  fromStats: (stats, extras) => {
    const billablePercent =
      stats.count === 0
        ? 0
        : Math.round(((stats.groups.isBillable?.true ?? 0) / stats.count) * 100);
    return [
      {
        label: 'Hours This Week',
        value: (extras.weekHours?.sums.hours ?? 0).toFixed(1),
        color: 'success',
      },
      { label: 'Billable %', value: `${billablePercent}%`, color: 'info' },
      {
        label: 'Total Entries',
        value: stats.count.toLocaleString('en-US'),
        color: 'warning',
      },
      {
        label: 'Total Cost',
        value: `$${Math.round(stats.sums.totalCost ?? 0)}`,
        color: 'primary',
      },
    ];
  },
};
