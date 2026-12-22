/** ProjectStats header widget, bound to the filtered query. */

import { num } from '../../shared/projects';
import { type DemoRecord } from '../../../../../types';
import { type StatDef } from 'filament-ui-react/components/widgets';

export function ProjectStatsWidget(records: DemoRecord[]): StatDef[] {
  const withEstimate = records.filter((r) => num(r.estimatedHours) > 0);
  const avgCompletion =
    withEstimate.length === 0
      ? 0
      : Math.round(
          withEstimate.reduce(
            (sum, r) => sum + (num(r.actualHours) / num(r.estimatedHours)) * 100,
            0,
          ) / withEstimate.length,
        );
  return [
    {
      label: 'Active Projects',
      value: records.filter((r) => r.status === 'active').length,
      color: 'success',
    },
    {
      label: 'Total Budget',
      value: `$${Math.round(records.reduce((sum, r) => sum + num(r.budget), 0))}`,
      color: 'info',
    },
    {
      label: 'Total Spent',
      value: `$${Math.round(records.reduce((sum, r) => sum + num(r.spent), 0))}`,
      color: 'warning',
    },
    { label: 'Avg Completion', value: `${avgCompletion}%`, color: 'primary' },
  ];
}
