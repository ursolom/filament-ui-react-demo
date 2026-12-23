/** Order form schema pieces (wizard steps / edit sections) and item pricing. */

import {
  num,
  str,
  enumOptions,
} from '../../shared/shop';
import {
  type DemoCtx,
  type FieldDef,
} from '../../../../../types';
import {
  COUNTRY_CODE,
  ORDER_STATUS,
} from 'filament-ui-react/state';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-002 — Shop / Orders                                   */
/* ------------------------------------------------------------------ */

/**
 * Order details fields (wizard step 1 / edit details section).
 * The AddressForm composite is flattened to transient `address*` form
 * fields: the address lives in the orderAddresses morphOne collection,
 * so beforeSave strips them and afterSave upserts the address record.
 * TODO-VERIFY: edit-form hydration of the address fields needs engine
 * support (record has no address fields to fill from).
 */
export function orderDetailsFields(): FieldDef[] {
  return [
    {
      name: 'number',
      kind: 'text',
      label: 'Number',
      span: 3,
      required: true,
      disabled: true,
      maxLength: 32,
      unique: true,
    },
    {
      name: 'customerId',
      kind: 'select',
      label: 'Customer',
      span: 3,
      required: true,
      searchable: true,
      relation: { collection: 'customers', labelField: 'name' },
      // Inline create-option modal (§3.2): heading + submit label
      // "Create customer", width Large (Select modal default).
      createOption: {
        heading: 'Create customer',
        submitLabel: 'Create customer',
        collection: 'customers',
        fields: [
          {
            name: 'name',
            kind: 'text',
            label: 'Name',
            required: true,
            maxLength: 255,
          },
          {
            name: 'email',
            kind: 'email',
            label: 'Email address',
            required: true,
            email: true,
            maxLength: 255,
            unique: true,
          },
          { name: 'phone', kind: 'tel', label: 'Phone', maxLength: 255 },
        ],
        create: (ctx, data) => {
          const customer = ctx.store.create('customers', {
            name: str(data.name),
            email: str(data.email),
            phone: str(data.phone),
            photo: null,
            birthday: null,
            addressIds: [],
            deletedAt: null,
          } as never) as unknown as { id: string };
          return customer.id;
        },
      },
    },
    {
      name: 'status',
      kind: 'toggle-buttons',
      label: 'Status',
      required: true,
      inline: true,
      span: 'full',
      options: enumOptions(ORDER_STATUS),
    },
    {
      name: 'addressCountry',
      kind: 'select',
      label: 'Country',
      searchable: true,
      span: 'full',
      options: enumOptions(COUNTRY_CODE),
    },
    {
      name: 'addressStreet',
      kind: 'text',
      label: 'Street address',
      maxLength: 255,
      span: 'full',
    },
    { name: 'addressCity', kind: 'text', label: 'City', maxLength: 255, span: 2 },
    {
      name: 'addressState',
      kind: 'text',
      label: 'State / Province',
      maxLength: 255,
      span: 2,
    },
    {
      name: 'addressZip',
      kind: 'text',
      label: 'Zip / Postal code',
      maxLength: 255,
      span: 2,
    },
    { name: 'notes', kind: 'rich', label: 'Notes', span: 'full' },
  ];
}

/**
 * Order items repeater (wizard step 2 / edit "Order items" section).
 * Relationship repeater over orderItems; beforeSave/afterSave persist
 * the rows and compute totalPrice. The per-item openProduct action and
 * the edit section's Reset action have no descriptor equivalent
 * (DEMO-RESOURCE-002 §3.1, §3.4).
 */
export function orderItemsField(): FieldDef {
  return {
    name: 'items',
    kind: 'repeater',
    hiddenLabel: true,
    required: true,
    minItems: 1,
    defaultValue: [{ qty: 1 }],
    addLabel: 'Add item',
    itemFields: [
      {
        name: 'productId',
        kind: 'select',
        label: 'Product',
        required: true,
        searchable: true,
        relation: { collection: 'products', labelField: 'name' },
        // distinct(): a product may appear in only one item row.
        validate: (value, data) => {
          const items = Array.isArray(data.items) ? data.items : [];
          const duplicates = items.filter(
            (item) =>
              item !== null &&
              typeof item === 'object' &&
              (item as Record<string, unknown>).productId === value,
          );
          return duplicates.length > 1
            ? 'This product has already been selected.'
            : null;
        },
      },
      {
        name: 'qty',
        kind: 'number',
        label: 'Quantity',
        required: true,
        integer: true,
        minValue: 1,
        maxValue: 2147483647,
        defaultValue: 1,
      },
      {
        // Disabled + dehydrated in source, auto-filled from the product
        // price on product change; the descriptor derive hook has no
        // store access, so beforeSave fills it from the product.
        name: 'unitPrice',
        kind: 'number',
        label: 'Unit price',
        disabled: true,
        prefix: '$',
        step: 0.01,
        minValue: 0,
        maxValue: 99999999.99,
      },
    ],
  };
}

export interface OrderItemInput {
  productId: string;
  qty: number;
  unitPrice: number;
}

/** Normalise repeater data, pricing each item from its product. */
export function orderItemInputs(ctx: DemoCtx, data: Record<string, unknown>): OrderItemInput[] {
  if (!Array.isArray(data.items)) return [];
  return data.items
    .filter(
      (item): item is Record<string, unknown> =>
        item !== null && typeof item === 'object',
    )
    .filter((item) => str(item.productId) !== '')
    .map((item) => {
      const product = ctx.get('products', item.productId);
      return {
        productId: str(item.productId),
        qty: Math.max(1, Math.trunc(num(item.qty)) || 1),
        // Unit price is set from the product's current price (or 0).
        unitPrice: product ? num(product.price) : num(item.unitPrice),
      };
    });
}
