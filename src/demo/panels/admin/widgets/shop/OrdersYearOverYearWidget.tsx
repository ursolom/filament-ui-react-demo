/** Orders year-over-year chart widget (DEMO-DASHBOARD-002). */

import { LineChartWidget } from 'filament-ui-react/components/widgets';
import {
  byMonth,
  monthLabels,
} from '../../../../lib/metrics';
import { type DemoRecord } from '../../../../types';

export function OrdersYearOverYearWidget({ orders, ordersAll }: { orders: DemoRecord[]; ordersAll: DemoRecord[] }) {
  return (
    <LineChartWidget
      heading="Orders Year-over-Year"
      options={{ legendPosition: 'bottom' }}
      data={{
        labels: monthLabels(),
        datasets: [
          { label: 'Last 12 Months', data: byMonth(orders, 'createdAt'), color: 'primary', fill: true },
          {
            label: 'Prior 12 Months',
            data: byMonth(ordersAll, 'createdAt', 12, 1),
            color: 'gray',
            borderDash: [5, 5],
          },
        ],
      }}
    />
  );
}
