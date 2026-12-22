/** DEMO-DASHBOARD-003 — HR dashboard page (DEMO-WIDGET-009..013). */

import { DashboardPage } from 'filament-ui-react/components/panels';
import { WidgetGrid } from 'filament-ui-react/components/widgets';
import { useSimulatedLoading } from '../../../lib/latency';
import { num } from '../../../lib/metrics';
import { type DemoCtx } from '../../../types';
import { DashboardLoading } from '../widgets/DashboardLoading';
import { BudgetBurnRateWidget } from '../widgets/hr/BudgetBurnRateWidget';
import { DepartmentLeaveLoadWidget } from '../widgets/hr/DepartmentLeaveLoadWidget';
import { HrStatsOverviewWidget } from '../widgets/hr/HrStatsOverviewWidget';
import { ProjectHealthWidget } from '../widgets/hr/ProjectHealthWidget';
import { UtilizationRateWidget } from '../widgets/hr/UtilizationRateWidget';

export function HrDashboard({ ctx }: { ctx: DemoCtx }) {
  const loading = useSimulatedLoading('dashboard:hr');
  const employees = ctx.all('employees');
  const departments = ctx.all('departments');
  const leave = ctx.all('leaveRequests');
  const projects = ctx.all('projects');
  const timesheets = ctx.all('timesheets');

  const active = employees.filter((e) => e.isActive);
  const tenureYears = active.length
    ? active.reduce(
        (sum, e) =>
          sum +
          (Date.now() - new Date(String(e.hireDate)).getTime()) /
            (365.25 * 86400000),
        0,
      ) / active.length
    : 0;
  const inactive = employees.length - active.length;
  const capacity = departments.reduce((sum, d) => sum + num(d.headcountLimit), 0);
  const contractors = employees.filter((e) => e.employmentType === 'contractor').length;

  const leaveByDepartment = departments.map((department) => {
    const memberIds = new Set(
      employees.filter((e) => e.departmentId === department.id).map((e) => e.id),
    );
    return leave.filter((l) => memberIds.has(String(l.employeeId))).length;
  });

  const projectStatuses = ['planning', 'active', 'on_hold', 'completed', 'cancelled'];
  const hoursByMonth = new Array<number>(12).fill(0);
  const now = new Date();
  for (const sheet of timesheets) {
    const date = new Date(String(sheet.date));
    const monthsAgo =
      (now.getFullYear() - date.getFullYear()) * 12 + (now.getMonth() - date.getMonth());
    if (monthsAgo >= 0 && monthsAgo < 12) {
      hoursByMonth[11 - monthsAgo] += num(sheet.hours) + num(sheet.minutes) / 60;
    }
  }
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
        <UtilizationRateWidget hoursByMonth={hoursByMonth} />
        <BudgetBurnRateWidget budget={budget} spent={spent} />
      </WidgetGrid>
      )}
    </DashboardPage>
  );
}
