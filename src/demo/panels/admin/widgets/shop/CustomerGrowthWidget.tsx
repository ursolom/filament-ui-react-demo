/** Customer growth chart widget (DEMO-DASHBOARD-002). */

import { LineChartWidget } from 'filament-ui-react/components/widgets';
import {
  byMonth,
  monthLabels,
} from '../../../../lib/metrics';
import { type DemoRecord } from '../../../../types';

/**
 * Page-filter scope for Customer Growth (dashboards/shop.md: every
 * widget except FlaggedOrders consumes the filters form). Customers
 * have no order status/category, so the date range applies to the
 * customer created_at the chart buckets by.
 */
export function customersInDateRange(
  customers: DemoRecord[],
  startDate: string | null,
  endDate: string | null,
): DemoRecord[] {
  if (!startDate && !endDate) return customers;
  return customers.filter((customer) => {
    const date = String(customer.createdAt ?? '').slice(0, 10);
    if (startDate && date < startDate) return false;
    if (endDate && date > endDate) return false;
    return true;
  });
}

export function CustomerGrowthWidget({ customers }: { customers: DemoRecord[] }) {
  return (
    <LineChartWidget
      heading="Customer Growth"
      options={{ legend: false }}
      data={{
        labels: monthLabels(),
        datasets: [
          {
            label: 'New Customers',
            data: byMonth(customers, 'createdAt'),
            color: 'success',
            fill: true,
          },
        ],
      }}
    />
  );
}
