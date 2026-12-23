/** Budget burn rate chart widget (DEMO-DASHBOARD-003). */

import { LineChartWidget } from 'filament-ui-react/components/widgets';
import { monthLabels } from '../../../../lib/metrics';

export function BudgetBurnRateWidget({
  budget,
  cumulativeExpenses,
}: {
  budget: number;
  cumulativeExpenses: number[];
}) {
  return (
    <LineChartWidget
      heading="Budget Burn Rate"
      options={{ legendPosition: 'bottom' }}
      data={{
        labels: monthLabels(),
        datasets: [
          {
            label: 'Budget',
            data: monthLabels().map((_, i) =>
              Math.round((budget / 12) * (i + 1)),
            ),
            color: 'gray',
            borderDash: [5, 5],
          },
          {
            label: 'Cumulative Expenses',
            color: 'danger',
            data: cumulativeExpenses,
            fill: true,
          },
        ],
      }}
    />
  );
}
