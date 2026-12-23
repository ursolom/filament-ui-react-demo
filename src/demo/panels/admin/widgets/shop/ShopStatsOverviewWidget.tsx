/** Shop dashboard stats overview widget (DEMO-DASHBOARD-002). */

import { StatsOverviewWidget } from 'filament-ui-react/components/widgets';
import {
  money,
  pct,
} from '../../../../lib/formatting';
import {
  byMonth,
  num,
  sumByMonth,
} from '../../../../lib/metrics';
import { type DemoRecord } from '../../../../types';

export function ShopStatsOverviewWidget({
  customers,
  orders,
  items,
  ordersByCustomer,
  repeatCustomers,
  cancelled,
  revenue,
}: {
  customers: DemoRecord[];
  orders: DemoRecord[];
  items: DemoRecord[];
  ordersByCustomer: Map<string, number>;
  repeatCustomers: number;
  cancelled: number;
  revenue: number;
}) {
  return (
    <div className="fi-demo-widget-full">
      <StatsOverviewWidget
        stats={[
          {
            label: 'Repeat Customer Rate',
            // Denominator is all customers, matching the
            // "X of N customers" description (it previously
            // divided by ordering customers only, so the rate
            // and the description disagreed).
            value: pct(
              customers.length
                ? (repeatCustomers / customers.length) * 100
                : 0,
            ),
            description: `${repeatCustomers} of ${customers.length} customers`,
            descriptionIcon: 'o-arrow-path',
            color: 'success',
            chart: byMonth(customers, 'createdAt', 7),
          },
          {
            label: 'Avg Items / Order',
            value: orders.length
              ? (items.reduce((s, i) => s + num(i.qty), 0) / orders.length).toFixed(1)
              : '0',
            description: `${items.reduce((sum, i) => sum + num(i.qty), 0)} items, ${orders.length} orders`,
            descriptionIcon: 'o-shopping-cart',
            color: 'info',
            chart: byMonth(orders, 'createdAt', 7),
          },
          {
            label: 'Cancellation Rate',
            value: pct(orders.length ? (cancelled / orders.length) * 100 : 0),
            description: `${cancelled} cancelled orders`,
            descriptionIcon: 'o-x-circle',
            color:
              orders.length && (cancelled / orders.length) * 100 > 10
                ? 'danger'
                : 'warning',
            chart: byMonth(
              orders.filter((o) => o.status === 'cancelled'),
              'createdAt',
              7,
            ),
          },
          {
            label: 'Revenue / Customer',
            value: money(customers.length ? revenue / customers.length : 0),
            description: `${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(revenue)} total revenue`,
            descriptionIcon: 'o-currency-dollar',
            color: 'success',
            chart: sumByMonth(orders, 'createdAt', 'totalPrice', 7),
          },
        ]}
      />
    </div>
  );
}
