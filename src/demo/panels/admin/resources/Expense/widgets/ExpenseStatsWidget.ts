/** ExpenseStats header widget, bound to the filtered query. */

import {
  num,
  str,
} from '../../shared/hr';
import {
  type DemoRecord,
  type ResourceDef,
} from '../../../../../types';
import { type StatDef } from 'filament-ui-react/components/widgets';
import { type ServerFilters } from '../../../../../lib/data-api';

export function ExpenseStatsWidget(records: DemoRecord[]): StatDef[] {
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const avg = records.length
    ? Math.round(records.reduce((sum, r) => sum + num(r.totalAmount), 0) / records.length)
    : 0;
  const reimbursed = Math.round(
    records
      .filter((r) => r.status === 'reimbursed')
      .reduce((sum, r) => sum + num(r.totalAmount), 0),
  );
  return [
    {
      label: 'Pending Approval',
      value: records.filter((r) => r.status === 'submitted').length,
      color: 'warning',
    },
    {
      label: 'Approved This Month',
      value: records.filter(
        (r) =>
          r.status === 'approved' &&
          r.approvedAt &&
          Date.parse(str(r.approvedAt)) >= monthStart.getTime(),
      ).length,
      color: 'success',
    },
    { label: 'Avg Expense', value: `$${avg.toLocaleString('en-US')}`, color: 'info' },
    {
      label: 'Total Reimbursed',
      value: `$${reimbursed.toLocaleString('en-US')}`,
      color: 'primary',
    },
  ];
}

/** Narrow to one status, respecting a status tab/filter already
 * applied (a conflicting status means the stat is zero: skip). */
function onlyStatus(status: string) {
  return (current: ServerFilters): ServerFilters | null => {
    const applied = current.status;
    if (applied === undefined) return { status };
    if (applied === status) return {};
    if (Array.isArray(applied) && applied.includes(status)) return { status };
    return null;
  };
}

/**
 * Server aggregates for the same stats (exact): pending from the
 * status group, approved-this-month and total-reimbursed from
 * extra status-filtered stats calls (groupBy counts cannot sum
 * amounts per status, and the month bound is a range filter).
 */
export const ExpenseStatsQuery: NonNullable<ResourceDef['headerStatsQuery']> = {
  agg: ['count', 'avg:totalAmount'],
  groupBy: ['status'],
  extra: [
    {
      key: 'approvedThisMonth',
      agg: ['count'],
      filters: (current) => {
        const narrowed = onlyStatus('approved')(current);
        if (!narrowed) return null;
        const monthStart = new Date();
        monthStart.setDate(1);
        monthStart.setHours(0, 0, 0, 0);
        return {
          ...narrowed,
          approvedAt: { from: monthStart.toISOString() },
        };
      },
    },
    {
      key: 'reimbursed',
      agg: ['sum:totalAmount'],
      filters: onlyStatus('reimbursed'),
    },
  ],
  fromStats: (stats, extras) => [
    {
      label: 'Pending Approval',
      value: stats.groups.status?.submitted ?? 0,
      color: 'warning',
    },
    {
      label: 'Approved This Month',
      value: extras.approvedThisMonth?.count ?? 0,
      color: 'success',
    },
    {
      label: 'Avg Expense',
      value: `$${Math.round(stats.avgs.totalAmount ?? 0).toLocaleString('en-US')}`,
      color: 'info',
    },
    {
      label: 'Total Reimbursed',
      value: `$${Math.round(extras.reimbursed?.sums.totalAmount ?? 0).toLocaleString('en-US')}`,
      color: 'primary',
    },
  ],
};
