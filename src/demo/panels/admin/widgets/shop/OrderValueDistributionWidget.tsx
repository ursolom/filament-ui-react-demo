/** Order value distribution chart widget (DEMO-DASHBOARD-002). */

import { BarChartWidget } from 'filament-ui-react/components/widgets';

export function OrderValueDistributionWidget({ buckets }: { buckets: number[] }) {
  return (
    <BarChartWidget
      heading="Order Value Distribution"
      options={{ legend: false }}
      data={{
        labels: ['$0-50', '$50-100', '$100-250', '$250-500', '$500-1k', '$1k+'],
        datasets: [
          {
            label: 'Orders',
            data: buckets,
            color: ['success', 'primary', 'info', 'warning', 'danger', 'danger'],
          },
        ],
      }}
    />
  );
}
