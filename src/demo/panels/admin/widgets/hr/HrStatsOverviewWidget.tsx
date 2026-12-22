/** HR dashboard stats overview widget (DEMO-DASHBOARD-003). */

import { StatsOverviewWidget } from 'filament-ui-react/components/widgets';
import { pct } from '../../../../lib/formatting';
import { byMonth } from '../../../../lib/metrics';
import { type DemoRecord } from '../../../../types';

export function HrStatsOverviewWidget({
  employees,
  active,
  tenureYears,
  inactive,
  capacity,
  contractors,
}: {
  employees: DemoRecord[];
  active: DemoRecord[];
  tenureYears: number;
  inactive: number;
  capacity: number;
  contractors: number;
}) {
  return (
    <div className="fi-demo-widget-full">
      <StatsOverviewWidget
        stats={[
          {
            label: 'Avg Tenure',
            value: `${tenureYears.toFixed(1)} yrs`,
            description: `${active.length} active employees`,
            descriptionIcon: 'o-clock',
            color: 'primary',
            chart: byMonth(active, 'hireDate'),
          },
          {
            label: 'Turnover Rate',
            value: pct(employees.length ? (inactive / employees.length) * 100 : 0),
            description: `${inactive} departed of ${employees.length}`,
            descriptionIcon: 'o-arrow-right-on-rectangle',
            color:
              employees.length && (inactive / employees.length) * 100 > 20
                ? 'danger'
                : 'warning',
            chart: byMonth(
              employees.filter((e) => !e.isActive),
              'createdAt',
            ),
          },
          {
            label: 'Open Capacity',
            value: String(Math.max(0, capacity - active.length)),
            description: `Limit: ${capacity}, filled: ${active.length}`,
            descriptionIcon: 'o-user-plus',
            color: capacity - active.length > 0 ? 'success' : 'gray',
            chart: byMonth(active, 'hireDate'),
          },
          {
            label: 'Contractor Ratio',
            value: pct(employees.length ? (contractors / employees.length) * 100 : 0),
            description: `${contractors} contractors`,
            descriptionIcon: 'o-briefcase',
            color: 'info',
            chart: byMonth(
              employees.filter((e) => e.employmentType === 'contractor'),
              'hireDate',
            ),
          },
        ]}
      />
    </div>
  );
}
