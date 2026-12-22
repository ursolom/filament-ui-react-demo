/** Project health chart widget (DEMO-DASHBOARD-003). */

import { BarChartWidget } from 'filament-ui-react/components/widgets';
import { type DemoRecord } from '../../../../types';

export function ProjectHealthWidget({ projects, projectStatuses }: {
  projects: DemoRecord[];
  projectStatuses: string[];
}) {
  return (
    <BarChartWidget
      heading="Project Health"
      data={{
        labels: projectStatuses.map(
          (s) => s.replace('_', ' ').replace(/^\w/, (c) => c.toUpperCase()),
        ),
        datasets: [
          {
            label: 'Projects',
            data: projectStatuses.map(
              (s) => projects.filter((p) => p.status === s).length,
            ),
            color: ['gray', 'success', 'warning', 'primary', 'danger'],
          },
        ],
      }}
    />
  );
}
