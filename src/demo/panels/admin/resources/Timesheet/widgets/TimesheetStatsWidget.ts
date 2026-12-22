/** TimesheetStats header widget, bound to the filtered query. */

import { num } from '../../shared/projects';
import { type DemoRecord } from '../../../../../types';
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
