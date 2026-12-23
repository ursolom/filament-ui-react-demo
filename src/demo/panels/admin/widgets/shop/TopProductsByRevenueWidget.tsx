/** Top products by revenue chart widget (DEMO-DASHBOARD-002). */

import { BarChartWidget } from 'filament-ui-react/components/widgets';
import { type DemoCtx } from '../../../../types';

export function TopProductsByRevenueWidget({ ctx, topProducts }: { ctx: DemoCtx; topProducts: [string, number][] }) {
  return (
    <BarChartWidget
      heading="Top Products by Revenue"
      options={{ legend: false, indexAxis: 'y' }}
      data={{
        labels: topProducts.map(([id]) => {
          const name = ctx.rel('products', id);
          return name.length > 25 ? `${name.slice(0, 25)}...` : name;
        }),
        datasets: [
          {
            label: 'Revenue',
            data: topProducts.map(([, v]) => Math.round(v)),
            color: 'primary',
          },
        ],
      }}
    />
  );
}
