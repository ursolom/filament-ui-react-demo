/** Shared payments schema/table for Order and Customer relation managers. */

import {
  str,
  enumOptions,
  moneyIn,
  medium,
} from './shop';
import {
  type DemoRecord,
  type FieldDef,
} from '../../../../types';
import { type ColumnDef } from 'filament-ui-react/components/tables';
import {
  CURRENCY_CODE,
  PAYMENT_METHOD,
  enumLabel,
} from 'filament-ui-react/state';

/* ------------------------------------------------------------------ */
/* Shared: payments (DEMO-RESOURCE-002 §5, DEMO-RESOURCE-003 §5.2)    */
/* ------------------------------------------------------------------ */

/** Payment amount validation shared by both payments managers. */
export const PAYMENT_AMOUNT_FIELD: FieldDef = {
  name: 'amount',
  kind: 'number',
  label: 'Amount',
  required: true,
  minValue: 0,
  maxValue: 99999999.99,
  pattern: /^\d{1,6}(\.\d{0,2})?$/,
};

export function paymentFields(): FieldDef[] {
  return [
    PAYMENT_AMOUNT_FIELD,
    {
      name: 'currency',
      kind: 'select',
      label: 'Currency',
      required: true,
      searchable: true,
      options: enumOptions(CURRENCY_CODE),
    },
    {
      name: 'provider',
      kind: 'toggle-buttons',
      label: 'Provider',
      required: true,
      inline: true,
      // TODO-VERIFY: full provider list UNVERIFIED (state/enums.ts);
      // stripe/paypal are the documented UI values.
      options: [
        { value: 'stripe', label: 'Stripe' },
        { value: 'paypal', label: 'PayPal' },
      ],
    },
    {
      name: 'method',
      kind: 'toggle-buttons',
      label: 'Method',
      required: true,
      inline: true,
      options: enumOptions(PAYMENT_METHOD),
    },
  ];
}

/** Details/Context column groups shared by both payments managers. */
export function paymentColumns(): ColumnDef<DemoRecord>[] {
  return [
    {
      name: 'details',
      kind: 'column-group',
      label: 'Details',
      columns: [
        {
          name: 'reference',
          label: 'Reference',
          searchable: true,
          copyable: true,
          formatState: medium,
        },
        {
          name: 'amount',
          label: 'Amount',
          sortable: true,
          alignment: 'end',
          // money() in the record's own currency.
          formatState: (value, record) => moneyIn(value, record.currency),
        },
      ],
    },
    {
      name: 'context',
      kind: 'column-group',
      label: 'Context',
      columns: [
        {
          name: 'provider',
          label: 'Provider',
          sortable: true,
          // headline-formatted in source.
          formatState: (value) =>
            str(value).replace(/^\w/, (c) => c.toUpperCase()),
        },
        {
          name: 'method',
          label: 'Method',
          sortable: true,
          formatState: (value) =>
            enumLabel(PAYMENT_METHOD, str(value) as never) || str(value),
        },
      ],
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Shared: addresses manager (DEMO-RESOURCE-003 §5.1, 004 §5.2)       */
/* ------------------------------------------------------------------ */

/**
 * morphToMany addresses manager, identical for Customers and Brands:
 * Attach existing + Create in the header; Edit / Detach / Delete rows;
 * bulk Detach / Delete (all real). The owner side id array is
 * `addressIds` on both customers and brands (relationships.ts).
 */
