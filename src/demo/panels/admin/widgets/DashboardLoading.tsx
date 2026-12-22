/** Widget loading placeholders while simulated data latency runs. */

import { WidgetGrid } from 'filament-ui-react/components/widgets';

/**
 * Gray skeleton bars in card footprints — same visual language as the
 * table skeleton (.fi-ta-skeleton-bar), not spinner cards (round-4:
 * dashboards showed spinner LoadingSection cards while tables showed
 * gray bars; official lazy widgets paint gray placeholder bars).
 */
function SkeletonCard({ height, bars }: { height: string; bars: string[] }) {
  return (
    <div
      className="fi-demo-skeleton-card"
      style={{ minHeight: height }}
      aria-hidden="true"
    >
      {bars.map((width, index) => (
        <span
          key={index}
          className="fi-demo-skeleton-bar"
          data-testid="dashboard-skeleton-bar"
          style={{ width }}
        />
      ))}
    </div>
  );
}

export function DashboardLoading() {
  return (
    <div
      aria-busy="true"
      role="status"
      aria-label="Loading…"
      data-testid="dashboard-loading"
    >
      <WidgetGrid columns={{ default: 1, lg: 2 }}>
        <SkeletonCard height="10rem" bars={['40%', '70%', '55%']} />
        <SkeletonCard height="10rem" bars={['35%', '65%', '50%']} />
        <div className="fi-demo-widget-full">
          <SkeletonCard height="16rem" bars={['30%', '85%', '75%', '60%']} />
        </div>
      </WidgetGrid>
    </div>
  );
}
