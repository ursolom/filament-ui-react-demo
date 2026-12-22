/** OrderStats header widget with monthly sparklines, from the filtered query. */

import {
  num,
  round2,
  moneyUsd,
  monthlySparkline,
} from '../../shared/shop';
import { type DemoRecord } from '../../../../../types';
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
