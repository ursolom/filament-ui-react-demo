/** Payments relation manager for Customers (hasManyThrough via orders). */

import {
  paymentColumns,
  paymentFields,
} from '../../shared/payments';
import {
  str,
  medium,
} from '../../shared/shop';
import { type RelationManagerDef } from '../../../../../types';

export const customerPaymentsRelationManager: RelationManagerDef = {
  // Payments hasManyThrough via orders (customer-scoped variant).
  relationship: 'payments',
  title: 'Payments',
  collection: 'payments',
  rows: (ctx, parent) => {
    const orderIds = new Set(
      ctx
        .all('orders', true)
        .filter((order) => order.customerId === parent.id)
        .map((order) => order.id),
    );
    return ctx
      .all('payments')
      .filter((payment) => orderIds.has(str(payment.orderId)));
  },
  columns: (ctx) => [
    {
      name: 'orderId',
      label: 'Order number',
      searchable: true,
      sortable: true,
      getState: (record) => ctx.rel('orders', record.orderId, 'number'),
      formatState: medium,
      url: (record) => `/admin/shop/orders/${str(record.orderId)}/edit`,
    },
    ...paymentColumns(),
  ],
  defaultSort: { column: 'createdAt', direction: 'desc' },
  form: {
    columns: 2,
    sections: [
      {
        fields: [
          {
            // Restricted to this customer's orders and hidden on
            // edit (shop-customers.md §5.2); `parent` is the
            // customer record from the relation manager.
            name: 'orderId',
            kind: 'select',
            label: 'Order',
            required: true,
            searchable: true,
            visibleWhen: (_data, operation) => operation === 'create',
            options: (ctx, _data, parent) =>
              ctx
                .all('orders', true)
                .filter((order) => !parent || order.customerId === parent.id)
                .map((order) => ({
                  value: order.id,
                  label: str(order.number),
                })),
          },
          {
            name: 'reference',
            kind: 'text',
            label: 'Reference',
            required: true,
          },
          ...paymentFields(),
        ],
      },
    ],
  },
  canCreate: true,
  canEdit: true,
  canView: false,
  canDelete: true,
};
