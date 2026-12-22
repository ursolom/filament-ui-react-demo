/** Flagged orders table widget; ignores page filters (spec-verified). */

import { TableWidget } from 'filament-ui-react/components/widgets';
import { ORDER_STATUS } from 'filament-ui-react/state';
import { money } from '../../../../lib/formatting';
import {
  type DemoCtx,
  type DemoRecord,
} from '../../../../types';

export function FlaggedOrdersWidget({ ctx, flagged }: { ctx: DemoCtx; flagged: DemoRecord[] }) {
  return (
    <div className="fi-demo-widget-full">
      <TableWidget<DemoRecord>
        heading="Flagged Orders"
        records={flagged}
        filters={[]}
        columnManager={false}
        searchable
        paginated
        defaultPerPage={5}
        pageSizeOptions={[5, 10, 25, 50]}
        defaultSort={{ column: 'days_old', direction: 'desc' }}
        columns={[
          {
            name: 'number',
            label: 'Number',
            copyable: true,
            sortable: true,
            searchable: true,
            formatState: (value) => {
              const text = String(value ?? '');
              return text.startsWith('ORD-') ? text : `ORD-${text}`;
            },
          },
          {
            name: 'customer',
            label: 'Customer',
            sortable: true,
            searchable: true,
            getState: (r) => ctx.rel('customers', r.customerId),
          },
          {
            name: 'status',
            label: 'Status',
            badge: true,
            sortable: true,
            options: Object.fromEntries(
              ORDER_STATUS.map((o) => [o.value, o.label]),
            ),
            color: (value) =>
              ORDER_STATUS.find((o) => o.value === value)?.color,
          },
          {
            name: 'totalPrice',
            label: 'Total',
            money: 'USD',
            alignment: 'end',
            sortable: true,
          },
          {
            name: 'days_old',
            label: 'Days old',
            sortable: true,
            getState: (r) =>
              Math.floor(
                (Date.now() - new Date(String(r.createdAt)).getTime()) / 86400000,
              ),
            numeric: true,
            alignment: 'end',
          },
          {
            name: 'issue',
            label: 'Issue',
            badge: true,
            getState: (r) =>
              r.status === 'new' ? 'Awaiting processing' : 'Stuck in processing',
            color: (_v, r) => (r.status === 'new' ? 'warning' : 'danger'),
          },
        ]}
        recordUrl={(r) => `/admin/shop/orders/${r.id}/edit`}
      />
    </div>
  );
}
