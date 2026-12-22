/** Utilization rate chart widget (DEMO-DASHBOARD-003). */

import { LineChartWidget } from 'filament-ui-react/components/widgets';
import { monthLabels } from '../../../../lib/metrics';

export function UtilizationRateWidget({ hoursByMonth }: { hoursByMonth: number[] }) {
  return (
    <LineChartWidget
      heading="Utilization Rate"
      data={{
        labels: monthLabels(),
        datasets: [
          {
            label: 'Utilization %',
            data: hoursByMonth.map((h) => Math.round(h)),
            color: 'info',
            fill: true,
          },
        ],
      }}
    />
  );
}
