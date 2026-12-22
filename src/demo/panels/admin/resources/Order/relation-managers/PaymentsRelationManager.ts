/** Payments relation manager for Orders (hasMany). */

import {
  paymentColumns,
  paymentFields,
} from '../../shared/payments';
import { type RelationManagerDef } from '../../../../../types';

export const paymentsRelationManager: RelationManagerDef = {
  // PaymentsRelationManager (hasMany), below the edit form.
  relationship: 'payments',
  title: 'Payments',
  collection: 'payments',
  rows: (ctx, parent) =>
    ctx.all('payments').filter((payment) => payment.orderId === parent.id),
  columns: () => paymentColumns(),
  defaultSort: { column: 'createdAt', direction: 'desc' },
  form: {
    columns: 2,
    sections: [
      {
        fields: [
          {
            name: 'reference',
            kind: 'text',
            label: 'Reference',
            required: true,
            span: 'full',
          },
          ...paymentFields(),
        ],
      },
    ],
  },
  createDefaults: (_ctx, parent) => ({ orderId: parent.id }),
  canCreate: true,
  canEdit: true,
  canView: false,
  // Payment deletes are real (no override).
  canDelete: true,
};
