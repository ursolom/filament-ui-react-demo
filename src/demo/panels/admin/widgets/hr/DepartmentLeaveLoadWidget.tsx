/** Department leave load chart widget (DEMO-DASHBOARD-003). */

import { BarChartWidget } from 'filament-ui-react/components/widgets';
import { type DemoRecord } from '../../../../types';

export function DepartmentLeaveLoadWidget({ departments, leaveByDepartment }: {
  departments: DemoRecord[];
  leaveByDepartment: number[];
}) {
  return (
    <BarChartWidget
      heading="Department Leave Load"
      options={{ legend: false }}
      data={{
        labels: departments.map((d) => String(d.name)),
        datasets: [{ label: 'Leave Days', data: leaveByDepartment, color: 'info' }],
      }}
    />
  );
}
