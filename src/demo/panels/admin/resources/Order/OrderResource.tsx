/** DEMO-RESOURCE-002 — Shop / Orders resource descriptor. */

import { paymentsRelationManager } from './relation-managers/PaymentsRelationManager';
import {
  orderDetailsFields,
  orderItemInputs,
  orderItemsField,
} from './schemas/OrderFormSchema';
import {
  OrderStatsWidget,
  OrderStatsQuery,
} from './widgets/OrderStatsWidget';
import {
  num,
  str,
  round2,
  enumIcon,
  formatOrderDate,
  updateRecord,
  createRecord,
  medium,
  editAction,
  blockedDeleteAction,
  restoreForceDeleteActions,
  metaSidebarSection,
} from '../shared/shop';
import {
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
} from '../../../../types';
import {
  ORDER_STATUS,
  enumOption,
} from 'filament-ui-react/state';
import { orderGlobalSearch } from '../meta';

/** OR- + 6 digits, unique against existing orders. */
export function generateOrderNumber(ctx: DemoCtx): string {
  const taken = new Set(ctx.all('orders', true).map((o) => String(o.number)));
  let number = '';
  do {
    number = `OR-${Math.floor(100000 + Math.random() * 900000)}`;
  } while (taken.has(number));
  return number;
}

/** Ship overwrites the order notes with the entered value (or null). */
function shipOrder(
  ctx: DemoCtx,
  record: DemoRecord | undefined,
  data: Record<string, unknown>,
) {
  if (!record) return;
  updateRecord(ctx, 'orders', record.id, {
    status: 'shipped',
    notes: str(data.notes) === '' ? null : str(data.notes),
  });
}

export const OrderResource: ResourceDef = {
  id: 'DEMO-RESOURCE-002',
  slug: 'shop/orders',
  collection: 'orders',
  label: 'Orders',
  modelLabel: 'Order',
  recordTitleField: 'number',
  // Index / wizard create / edit; no view page. Trashed orders still
  // open on edit (soft-delete scope removed from route binding).
  archetype: 'full',
  wizard: [
    {
      label: 'Order Details',
      schema: {
        sections: [{ columns: 6, fields: orderDetailsFields() }],
      },
    },
    {
      label: 'Order Items',
      schema: {
        sections: [{ fields: [orderItemsField()] }],
      },
    },
  ],
  form: {
    columns: 3,
    sections: [
      { span: 2, columns: 6, fields: orderDetailsFields() },
      {
        heading: 'Order items',
        span: 2,
        fields: [orderItemsField()],
      },
      // Edit-only sidebar: Order date / Last modified (absolute).
      metaSidebarSection('Order date'),
    ],
  },
  columns: (ctx) => [
    {
      name: 'number',
      label: 'Number',
      copyable: true,
      sortable: true,
      searchable: true,
      formatState: medium,
    },
    {
      name: 'customerId',
      label: 'Customer',
      sortable: true,
      searchable: true,
      toggleable: true,
      getState: (record) => ctx.rel('customers', record.customerId, 'name'),
    },
    {
      name: 'status',
      label: 'Status',
      badge: true,
      options: Object.fromEntries(
        ORDER_STATUS.map((option) => [option.value, option.label]),
      ),
      color: (value) => enumOption(ORDER_STATUS, str(value) as never)?.color,
      icon: (value) =>
        enumIcon(enumOption(ORDER_STATUS, str(value) as never)?.icon),
    },
    {
      name: 'totalPrice',
      label: 'Total price',
      money: 'USD',
      alignment: 'end',
      sortable: true,
      searchable: true,
      summaries: [{ kind: 'sum', money: 'USD', scope: 'all' }],
    },
    {
      name: 'shippingPrice',
      label: 'Shipping cost',
      money: 'USD',
      alignment: 'end',
      sortable: true,
      searchable: true,
      toggleable: true,
      summaries: [{ kind: 'sum', money: 'USD', scope: 'all' }],
    },
    {
      name: 'createdAt',
      label: 'Order date',
      date: true,
      sortable: true,
      toggleable: true,
      formatState: formatOrderDate,
    },
  ],
  // Optional collapsible grouping by created_at ("Order date"),
  // date-grouped; user-selectable, not applied by default (§4).
  groups: () => [
    {
      name: 'createdAt',
      label: 'Order date',
      collapsible: true,
      getValue: (record) => str(record.createdAt).slice(0, 10),
      getTitle: (value) => formatOrderDate(value),
    },
  ],
  filters: () => [
    { name: 'trashed', kind: 'trashed', label: 'Trashed' },
    {
      name: 'createdAt',
      kind: 'filter',
      label: 'Order date',
      // Custom date-range filter: whereDate(created_at >= from / <= until),
      // each bound only when set; indicators "Order from/until {date}".
      // TODO-VERIFY: the from/until DatePicker form (dynamic placeholders
      // "Dec 18, {last year}" / today) needs the engine's custom-filter
      // form renderer; the predicate + indicators are defined here.
      apply: (record, value) => {
        const range = (value ?? {}) as { from?: string; until?: string };
        const day = str(record.createdAt).slice(0, 10);
        if (range.from && day < range.from.slice(0, 10)) return false;
        if (range.until && day > range.until.slice(0, 10)) return false;
        return true;
      },
      indicators: (value) => {
        const range = (value ?? {}) as { from?: string; until?: string };
        const labels: string[] = [];
        if (range.from) labels.push(`Order from ${range.from.slice(0, 10)}`);
        if (range.until) labels.push(`Order until ${range.until.slice(0, 10)}`);
        return labels;
      },
    },
  ],
  defaultSort: { column: 'createdAt', direction: 'desc' },
  // Status tabs: All + one per status, badge = count, badge colour from
  // the enum. (Tab badge colour has no descriptor field; counts only.)
  tabs: [
    {
      id: 'all',
      label: 'All',
      badge: (ctx) => ctx.all('orders').length,
    },
    ...ORDER_STATUS.map((option) => ({
      id: option.value,
      label: option.label,
      badgeColor: option.color,
      badge: (ctx: DemoCtx) =>
        ctx.all('orders').filter((order) => order.status === option.value)
          .length,
      filter: (record: DemoRecord) => record.status === option.value,
      serverFilter: { status: option.value },
    })),
  ],
  // OrderStats: 3 stats with 12-point monthly sparklines, from the
  // filtered table query.

  headerStats: OrderStatsWidget,
  headerStatsQuery: OrderStatsQuery,

  createDefaults: (ctx) => ({
    // 'OR-' . random_int(100000, 999999)
    number: generateOrderNumber(ctx),
    customerId: null,
    status: 'new',
    totalPrice: 0,
    shippingPrice: 0,
    shippingMethod: '',
    notes: null,
    deletedAt: null,
  }),
  // Relationship repeater rows live in orderItems, not on the order
  // record: hydrate them or the edit form shows one blank item and
  // can never save ("product field is required").
  fillEditData: (ctx, record) => ({
    items: ctx
      .all('orderItems')
      .filter((item) => item.orderId === record.id)
      .map((item) => ({
        productId: item.productId,
        qty: item.qty,
        unitPrice: item.unitPrice,
      })),
  }),
  beforeSave: (ctx, data, _operation, record) => {
    const items = orderItemInputs(ctx, data);
    const {
      items: _items,
      addressCountry: _country,
      addressStreet: _street,
      addressCity: _city,
      addressState: _state,
      addressZip: _zip,
      ...rest
    } = data;
    // TODO-VERIFY: how total_price is computed in the demo is UNVERIFIED
    // (no observer/mutator in the model); items sum + shipping matches
    // state/selectors.ts orderComputedTotal.
    const shippingPrice =
      record !== undefined
        ? num(record.shippingPrice)
        : num(data.shippingPrice);
    return {
      ...rest,
      totalPrice: round2(
        items.reduce((sum, item) => sum + item.qty * item.unitPrice, 0) +
          shippingPrice,
      ),
    };
  },
  afterSave: (ctx, record, data, operation) => {
    // Sync orderItems from the repeater (skipped when the edit form did
    // not carry items, so existing rows are not wiped).
    if (Array.isArray(data.items)) {
      for (const existing of ctx
        .all('orderItems')
        .filter((item) => item.orderId === record.id)) {
        ctx.store.remove('orderItems', existing.id);
      }
      orderItemInputs(ctx, data).forEach((item, index) => {
        createRecord(ctx, 'orderItems', {
          orderId: record.id,
          productId: item.productId,
          qty: item.qty,
          unitPrice: item.unitPrice,
          sort: index,
        });
      });
    }
    // AddressForm: update-or-create on the morphOne address relation.
    const address = {
      country: str(data.addressCountry),
      street: str(data.addressStreet),
      city: str(data.addressCity),
      state: str(data.addressState),
      zip: str(data.addressZip),
    };
    if (Object.values(address).some((value) => value !== '')) {
      const existing = ctx
        .all('orderAddresses')
        .find(
          (row) =>
            row.addressableType === 'Order' && row.addressableId === record.id,
        );
      if (existing) {
        updateRecord(ctx, 'orderAddresses', existing.id, address);
      } else {
        createRecord(ctx, 'orderAddresses', {
          addressableType: 'Order',
          addressableId: record.id,
          ...address,
        });
      }
    }
    if (operation === 'create') {
      const itemCount = orderItemInputs(ctx, data).length;
      // Database notification with a View action to the edit page; the
      // notifyDb descriptor has no action-link field.
      ctx.notifyDb({
        title: 'New order',
        icon: 'o-shopping-bag',
        status: 'info',
        body: `**${ctx.rel('customers', record.customerId, 'name')} ordered ${itemCount} product${itemCount === 1 ? '' : 's'}.**`,
        actions: [
          {
            id: 'view',
            label: 'View',
            href: `/admin/shop/orders/${record.id}/edit`,
          },
        ],
      });
    }
  },
  // Row actions inside one ActionGroup, visibility by status.
  recordActionsGrouped: true,
  recordActions: [
    {
      name: 'process',
      label: 'Process',
      icon: 'arrow-path',
      color: 'warning',
      hidden: (record) => record?.status !== 'new',
      successTitle: 'Order is now processing',
      run: (ctx, record) => {
        if (record) updateRecord(ctx, 'orders', record.id, { status: 'processing' });
      },
    },
    {
      name: 'ship',
      label: 'Ship',
      icon: 'truck',
      color: 'success',
      hidden: (record) => record?.status !== 'processing',
      slideOver: true,
      submitLabel: 'Ship',
      form: [
        {
          name: 'notes',
          kind: 'textarea',
          label: 'Shipping notes',
          rows: 3,
        },
      ],
      successTitle: 'Order shipped',
      // Extra footer action ship_and_notify (§4): same mutation,
      // toast "Order shipped & customer notified".
      extraModalActions: [
        {
          name: 'ship_and_notify',
          label: 'Ship & notify customer',
          color: 'info',
          successTitle: 'Order shipped & customer notified',
          run: shipOrder,
        },
      ],
      run: shipOrder,
    },
    {
      name: 'deliver',
      label: 'Deliver',
      icon: 'check-badge',
      color: 'success',
      hidden: (record) => record?.status !== 'shipped',
      requiresConfirmation: true,
      successTitle: 'Order marked as delivered',
      run: (ctx, record) => {
        if (record) updateRecord(ctx, 'orders', record.id, { status: 'delivered' });
      },
    },
    editAction('shop/orders'),
    {
      name: 'cancel',
      label: 'Cancel',
      icon: 'x-circle',
      color: 'danger',
      hidden: (record) =>
        record?.status === 'delivered' || record?.status === 'cancelled',
      disabled: (record) => record?.status === 'shipped',
      requiresConfirmation: true,
      run: (ctx, record) => {
        if (!record) return;
        updateRecord(ctx, 'orders', record.id, { status: 'cancelled' });
        ctx.toast({ title: 'Order cancelled', status: 'danger' });
      },
    },
    blockedDeleteAction(),
  ],
  bulkActions: [blockedDeleteAction()],
  tableDeleteBlocked: true,
  editHeaderActions: [
    {
      name: 'replicate',
      label: 'Replicate',
      icon: 'o-document-duplicate',
      color: 'gray',
      requiresConfirmation: true,
      run: (ctx, record) => {
        if (!record) return;
        // Same number format as create (OR- + 6 digits), items and
        // address copied so the replica's total still adds up.
        const copy = createRecord(ctx, 'orders', {
          customerId: record.customerId ?? null,
          number: generateOrderNumber(ctx),
          totalPrice: num(record.totalPrice),
          status: 'new',
          shippingPrice: num(record.shippingPrice),
          shippingMethod: str(record.shippingMethod),
          notes: record.notes ?? null,
          deletedAt: null,
        });
        for (const item of ctx
          .all('orderItems')
          .filter((row) => row.orderId === record.id)) {
          createRecord(ctx, 'orderItems', {
            orderId: copy.id,
            productId: item.productId,
            qty: item.qty,
            unitPrice: item.unitPrice,
            sort: item.sort,
          });
        }
        const address = ctx
          .all('orderAddresses')
          .find(
            (row) =>
              row.addressableType === 'Order' &&
              row.addressableId === record.id,
          );
        if (address) {
          createRecord(ctx, 'orderAddresses', {
            addressableType: 'Order',
            addressableId: copy.id,
            country: address.country,
            street: address.street,
            city: address.city,
            state: address.state,
            zip: address.zip,
          });
        }
        ctx.navigate(`/admin/shop/orders/${copy.id}/edit`);
      },
    },
    ...restoreForceDeleteActions('orders', 'shop/orders'),
  ],

  relationManagers: [paymentsRelationManager],

  globalSearch: orderGlobalSearch,
};
