/** Project health chart widget (DEMO-DASHBOARD-003). */

import { BarChartWidget } from 'filament-ui-react/components/widgets';
import { PROJECT_STATUS } from 'filament-ui-react/state';
import { type DemoRecord } from '../../../../types';

export function ProjectHealthWidget({
  projects,
}: {
  projects: DemoRecord[];
  projectStatuses?: string[];
}) {
  return (
    <BarChartWidget
      heading="Project Health"
      options={{ legend: false }}
      data={{
        // Labels/colors from the status enum itself ("On Hold",
        // completed = info), not hand-rolled strings.
        labels: PROJECT_STATUS.map((option) => option.label),
        datasets: [
          {
            label: 'Projects',
            data: PROJECT_STATUS.map(
              (option) =>
                projects.filter((p) => p.status === option.value).length,
            ),
            color: PROJECT_STATUS.map((option) => option.color ?? 'gray'),
          },
        ],
      }}
    />
  );
}
