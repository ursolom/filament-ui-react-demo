/** DEMO-DASHBOARD-003 — HR dashboard page (DEMO-WIDGET-009..013). */

import { DashboardPage } from 'filament-ui-react/components/panels';
import { WidgetGrid } from 'filament-ui-react/components/widgets';
import { useSimulatedLoading } from '../../../lib/latency';
import { num } from '../../../lib/metrics';
import { tenantRecords } from '../../../lib/tenant-scope';
import { type DemoCtx } from '../../../types';
import { DashboardLoading } from '../widgets/DashboardLoading';
import { BudgetBurnRateWidget } from '../widgets/hr/BudgetBurnRateWidget';
import { DepartmentLeaveLoadWidget } from '../widgets/hr/DepartmentLeaveLoadWidget';
import { HrStatsOverviewWidget } from '../widgets/hr/HrStatsOverviewWidget';
import { ProjectHealthWidget } from '../widgets/hr/ProjectHealthWidget';
import { UtilizationRateWidget } from '../widgets/hr/UtilizationRateWidget';

export function HrDashboard({ ctx }: { ctx: DemoCtx }) {
  const loading = useSimulatedLoading('dashboard:hr');
  // Tenant-scoped like the shop dashboard: local store mixes
  // seeded tenants, widget numbers are the session org's only.
  const employees = tenantRecords(ctx, 'employees');
  const departments = tenantRecords(ctx, 'departments');
  const leave = tenantRecords(ctx, 'leaveRequests');
  const projects = tenantRecords(ctx, 'projects');
  const timesheets = tenantRecords(ctx, 'timesheets');

  const active = employees.filter((e) => e.isActive);
  // Valid hire dates only: one malformed/future date used to
  // turn the whole average into NaN/negative tenure.
  const tenureSamples = active
    .map((e) => new Date(String(e.hireDate)).getTime())
    .filter((t) => Number.isFinite(t) && t <= Date.now())
    .map((t) => (Date.now() - t) / (365.25 * 86400000));
  const tenureYears = tenureSamples.length
    ? tenureSamples.reduce((sum, years) => sum + years, 0) /
      tenureSamples.length
    : 0;
  const inactive = employees.length - active.length;
  const capacity = departments.reduce((sum, d) => sum + num(d.headcountLimit), 0);
  const contractors = employees.filter((e) => e.employmentType === 'contractor').length;

  const leaveByDepartment = departments.map((department) => {
    const memberIds = new Set(
      employees.filter((e) => e.departmentId === department.id).map((e) => e.id),
    );
    // The widget is labelled "Leave Days": sum daysRequested,
    // not the request count.
    return leave
      .filter((l) => memberIds.has(String(l.employeeId)))
      .reduce((sum, l) => sum + num(l.daysRequested), 0);
  });

  const projectStatuses = ['planning', 'active', 'on_hold', 'completed', 'cancelled'];
  const hoursByMonth = new Array<number>(12).fill(0);
  const now = new Date();
  for (const sheet of timesheets) {
    const date = new Date(String(sheet.date));
    if (Number.isNaN(date.getTime())) continue;
    const monthsAgo =
      (now.getFullYear() - date.getFullYear()) * 12 + (now.getMonth() - date.getMonth());
    if (monthsAgo >= 0 && monthsAgo < 12) {
      hoursByMonth[11 - monthsAgo] += num(sheet.hours) + num(sheet.minutes) / 60;
    }
  }
  // Utilization is a percentage of capacity (active headcount x
  // ~160 working hours/month); the widget previously plotted raw
  // hours under a "Utilization %" label (values in the hundreds).
  const monthlyCapacityHours = active.length * 160;
  const utilizationByMonth = hoursByMonth.map((hours) =>
    monthlyCapacityHours
      ? Math.round((hours / monthlyCapacityHours) * 1000) / 10
      : 0,
  );
  const budget = projects.reduce((s, p) => s + num(p.budget), 0);
  const spent = projects.reduce((s, p) => s + num(p.spent), 0);

  // Static chrome (heading) renders immediately; the skeleton
  // occupies only the widget/data region while data loads.
  return (
    <DashboardPage heading="HR Dashboard">
      {loading ? (
        <DashboardLoading />
      ) : (
      <WidgetGrid columns={{ default: 1, lg: 2 }}>
        <HrStatsOverviewWidget
          employees={employees}
          active={active}
          tenureYears={tenureYears}
          inactive={inactive}
          capacity={capacity}
          contractors={contractors}
        />
        <DepartmentLeaveLoadWidget
          departments={departments}
          leaveByDepartment={leaveByDepartment}
        />
        <ProjectHealthWidget projects={projects} projectStatuses={projectStatuses} />
        <UtilizationRateWidget utilizationByMonth={utilizationByMonth} />
        <BudgetBurnRateWidget budget={budget} spent={spent} />
      </WidgetGrid>
      )}
    </DashboardPage>
  );
}
