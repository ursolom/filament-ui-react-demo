/** Customer segments chart widget (DEMO-DASHBOARD-002). */

import { DoughnutChartWidget } from 'filament-ui-react/components/widgets';

export function CustomerSegmentsWidget({ segments }: { segments: number[] }) {
  return (
    <DoughnutChartWidget
      heading="Customer Segments"
      options={{ legendPosition: 'bottom' }}
      data={{
        labels: ['One-time (1)', 'Occasional (2-3)', 'Regular (4-9)', 'VIP (10+)'],
        datasets: [
          {
            label: 'Customers',
            data: segments,
            color: ['gray', 'primary', 'warning', 'success'],
          },
        ],
      }}
    />
  );
}
