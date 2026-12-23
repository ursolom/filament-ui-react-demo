/** Utilization rate chart widget (DEMO-DASHBOARD-003). */

import { LineChartWidget } from 'filament-ui-react/components/widgets';
import { monthLabels } from '../../../../lib/metrics';

export function UtilizationRateWidget({ utilizationByMonth }: { utilizationByMonth: number[] }) {
  return (
    <LineChartWidget
      heading="Utilization Rate"
      data={{
        labels: monthLabels(),
        datasets: [
          {
            label: 'Utilization %',
            data: utilizationByMonth,
            color: 'info',
            fill: true,
          },
        ],
      }}
    />
  );
}
