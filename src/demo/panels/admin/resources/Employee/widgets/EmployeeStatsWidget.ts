/** EmployeeStats header widget, bound to the filtered query. */

import { str } from '../../shared/hr';
import { type DemoRecord } from '../../../../../types';
import { type StatDef } from 'filament-ui-react/components/widgets';

export function EmployeeStatsWidget(records: DemoRecord[]): StatDef[] {
  const salaries = records
    .map((r) => r.salary)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const avgSalary = salaries.length
    ? Math.round(salaries.reduce((sum, v) => sum + v, 0) / salaries.length)
    : 0;
  const tenures = records
    .map((r) => Date.parse(str(r.hireDate)))
    .filter((t) => Number.isFinite(t))
    .map((t) => (Date.now() - t) / 86400000 / 365.25);
  const avgTenure = tenures.length
    ? tenures.reduce((sum, v) => sum + v, 0) / tenures.length
    : 0;
  return [
    { label: 'Total Employees', value: records.length },
    {
      label: 'Active Employees',
      value: records.filter((r) => r.isActive).length,
      color: 'success',
    },
    { label: 'Avg Salary', value: `$${avgSalary.toLocaleString('en-US')}`, color: 'info' },
    { label: 'Avg Tenure', value: `${avgTenure.toFixed(1)} years`, color: 'warning' },
  ];
}
