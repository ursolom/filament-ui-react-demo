/** Product margin analysis chart widget (DEMO-DASHBOARD-002). */

import { ScatterChartWidget } from 'filament-ui-react/components/widgets';
import { num } from '../../../../lib/metrics';
import { type DemoRecord } from '../../../../types';

export function ProductMarginAnalysisWidget({ products }: { products: DemoRecord[] }) {
  return (
    <ScatterChartWidget
      heading="Product Margin Analysis"
      options={{ legend: false }}
      data={{
        datasets: [
          {
            label: 'Products',
            color: 'primary',
            data: products.map((p) => ({
              x: num(p.price),
              y: num(p.price) - num(p.cost),
            })),
          },
        ],
      }}
    />
  );
}
