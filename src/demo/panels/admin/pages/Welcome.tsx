/** DEMO-DASHBOARD-001 — Welcome dashboard page. */

import { DashboardPage } from 'filament-ui-react/components/panels';
import { AccountWidget } from 'filament-ui-react/components/widgets';
import { FilamentInfoWidget } from 'filament-ui-react/components/widgets';
import { WidgetGrid } from 'filament-ui-react/components/widgets';
import { sessionUser } from 'filament-ui-react/state';
import { BRAND_LINKS, BRAND_VERSION, BrandLogo } from '../../../branding';
import { useSimulatedLoading } from '../../../lib/latency';
import { type DemoCtx } from '../../../types';
import { DashboardLoading } from '../widgets/DashboardLoading';
import { FeaturesOverview } from '../widgets/FeaturesOverview';

export function WelcomeDashboard({ ctx }: { ctx: DemoCtx }) {
  const user = sessionUser(ctx.state);
  const loading = useSimulatedLoading('dashboard:welcome');
  // Static chrome (heading) renders immediately; the skeleton
  // occupies only the widget/data region while data loads.
  return (
    <DashboardPage heading="Welcome to the filament-ui-react Demo!">
      {loading ? (
        <DashboardLoading />
      ) : (
      <WidgetGrid columns={{ default: 1, lg: 2 }}>
        <AccountWidget
          user={
            user
              ? {
                  // Official demo account is "Demo User"; the seed names
                  // the same account "Admin" (sidebar name is out of scope).
                  name: user.name === 'Admin' ? 'Demo User' : user.name,
                }
              : null
          }
          heading="Welcome"
          subline={user?.name === 'Admin' ? 'Demo User' : user?.name}
          onLogout={() => {
            ctx.store.logout();
            ctx.navigate('/admin/login');
          }}
        />
        <FilamentInfoWidget
          heading={<BrandLogo size={24} />}
          version={BRAND_VERSION}
          links={[
            { label: 'npm', href: BRAND_LINKS[0].href, icon: 'cube-transparent' },
            { label: 'Docs', href: BRAND_LINKS[1].href, icon: 'book-open' },
            { label: 'GitHub', href: BRAND_LINKS[2].href, icon: 'code-bracket' },
          ]}
        />
        <div className="fi-demo-widget-full">
          <FeaturesOverview ctx={ctx} />
        </div>
      </WidgetGrid>
      )}
    </DashboardPage>
  );
}
