/** ProductStats header widget, bound to the filtered table query. */

import {
  num,
  moneyUsd,
} from '../../shared/shop';
import { type DemoRecord } from '../../../../../types';
import { type StatDef } from 'filament-ui-react/components/widgets';

export function ProductStatsWidget(records: DemoRecord[]): StatDef[] {
  return [
    { label: 'Total products', value: records.length },
    {
      label: 'Product inventory',
      value: records.reduce((sum, record) => sum + num(record.qty), 0),
    },
    {
      label: 'Average price',
      value: moneyUsd(
        records.length === 0
          ? 0
          : records.reduce((sum, record) => sum + num(record.price), 0) /
              records.length,
      ),
    },
  ];
}
