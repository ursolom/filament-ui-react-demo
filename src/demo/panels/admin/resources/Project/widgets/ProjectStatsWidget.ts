/** ProjectStats header widget, bound to the filtered query. */

import { num } from '../../shared/projects';
import {
  type DemoRecord,
  type ResourceDef,
} from '../../../../../types';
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

/**
 * Server aggregates for the same stats. Avg Completion is
 * approximate server-side: sum(actual)/sum(estimated) (weighted)
 * instead of the local mean of per-project ratios, which no
 * aggregate expresses; projects with no estimate also count in
 * the sums where the local widget skips them.
 */
export const ProjectStatsQuery: NonNullable<ResourceDef['headerStatsQuery']> = {
  agg: ['count', 'sum:budget', 'sum:spent', 'sum:actualHours', 'sum:estimatedHours'],
  groupBy: ['status'],
  fromStats: (stats) => {
    const estimated = stats.sums.estimatedHours ?? 0;
    const avgCompletion =
      estimated > 0
        ? Math.round(((stats.sums.actualHours ?? 0) / estimated) * 100)
        : 0;
    return [
      {
        label: 'Active Projects',
        value: stats.groups.status?.active ?? 0,
        color: 'success',
      },
      {
        label: 'Total Budget',
        value: `$${Math.round(stats.sums.budget ?? 0)}`,
        color: 'info',
      },
      {
        label: 'Total Spent',
        value: `$${Math.round(stats.sums.spent ?? 0)}`,
        color: 'warning',
      },
      { label: 'Avg Completion', value: `${avgCompletion}%`, color: 'primary' },
    ];
  },
};
