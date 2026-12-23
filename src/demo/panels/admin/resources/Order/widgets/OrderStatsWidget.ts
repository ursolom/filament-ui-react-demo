/** OrderStats header widget with monthly sparklines, from the filtered query. */

import {
  num,
  round2,
  moneyUsd,
  monthlySparkline,
} from '../../shared/shop';
import {
  type DemoRecord,
  type ResourceDef,
} from '../../../../../types';
import { type StatDef } from 'filament-ui-react/components/widgets';

export function OrderStatsWidget(records: DemoRecord[]): StatDef[] {
  return [
    {
      label: 'Orders',
      value: records.length,
      chart: monthlySparkline(records, (bucket) => bucket.length),
    },
    {
      label: 'Open orders',
      value: records.filter(
        (record) => record.status === 'new' || record.status === 'processing',
      ).length,
      chart: monthlySparkline(
        records,
        (bucket) =>
          bucket.filter(
            (record) =>
              record.status === 'new' || record.status === 'processing',
          ).length,
      ),
    },
    {
      label: 'Average order value',
      value: moneyUsd(
        records.length === 0
          ? 0
          : records.reduce((sum, record) => sum + num(record.totalPrice), 0) /
              records.length,
      ),
      chart: monthlySparkline(records, (bucket) =>
        bucket.length === 0
          ? 0
          : round2(
              bucket.reduce((sum, record) => sum + num(record.totalPrice), 0) /
                bucket.length,
            ),
      ),
    },
  ];
}

/**
 * Server aggregates for the same stats (exact values). The
 * monthly sparklines need per-month buckets the stats endpoint
 * does not return, so server mode omits the charts rather than
 * fetching records to draw them; client fallback keeps them.
 */
export const OrderStatsQuery: NonNullable<ResourceDef['headerStatsQuery']> = {
  agg: ['count', 'avg:totalPrice'],
  groupBy: ['status'],
  fromStats: (stats) => [
    { label: 'Orders', value: stats.count },
    {
      label: 'Open orders',
      value:
        (stats.groups.status?.new ?? 0) +
        (stats.groups.status?.processing ?? 0),
    },
    {
      label: 'Average order value',
      value: moneyUsd(stats.avgs.totalPrice ?? 0),
    },
  ],
};
