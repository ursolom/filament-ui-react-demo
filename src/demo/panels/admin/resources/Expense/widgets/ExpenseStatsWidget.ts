/** ExpenseStats header widget, bound to the filtered query. */

import {
  num,
  str,
} from '../../shared/hr';
import { type DemoRecord } from '../../../../../types';
import { type StatDef } from 'filament-ui-react/components/widgets';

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
