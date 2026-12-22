/** DEMO-RESOURCE-001 — Shop / Products resource descriptor. */

import { commentsRelationManager } from './relation-managers/CommentsRelationManager';
import {
  productCreateDefaults,
  productForm,
} from './schemas/ProductFormSchema';
import {
  productColumns,
  productFilters,
} from './tables/ProductsTable';
import { ProductStatsWidget } from './widgets/ProductStatsWidget';
import {
  num,
  str,
  updateRecord,
  editAction,
  blockedDeleteAction,
} from '../shared/shop';
import { type ResourceDef } from '../../../../types';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-001 — Shop / Products                                 */
/* ------------------------------------------------------------------ */

export const ProductResource: ResourceDef = {
  id: 'DEMO-RESOURCE-001',
  slug: 'shop/products',
  collection: 'products',
  label: 'Products',
  modelLabel: 'Product',
  recordTitleField: 'name',
  // Index/create/edit only; no view page. Edit-page Delete is the plain
  // (real) engine default, unlike the blocked table deletes.
  archetype: 'full',
  form: productForm(false),
  columns: productColumns,
  filters: productFilters,
  // Official layout is the toolbar filters dropdown (right, ~320px).
  filtersLayout: 'above-content-collapsible',
  deferFilters: true,
  defaultSort: { column: 'name', direction: 'asc' },
  createDefaults: productCreateDefaults,
  // ProductStats: bound to the filtered table query, no polling.

  headerStats: ProductStatsWidget,

  // Row actions wrapped in one overflow ActionGroup.
  recordActionsGrouped: true,
  recordActions: [
    editAction('shop/products'),
    {
      name: 'toggle_visibility',
      label: (record) => (record?.isVisible ? 'Hide' : 'Show'),
      icon: (record) => (record?.isVisible ? 'o-eye-slash' : 'o-eye'),
      color: 'gray',
      run: (ctx, record) => {
        if (!record) return;
        updateRecord(ctx, 'products', record.id, {
          isVisible: !record.isVisible,
        });
      },
    },
    {
      name: 'adjust_price',
      label: 'Adjust price',
      // No 'currency-coin' in Heroicons; solid currency-dollar is
      // the coin glyph. Orange = the warning (amber) ramp.
      icon: 'currency-dollar',
      color: 'warning',
      modalIcon: 'currency-dollar',
      modalDescription:
        'Adjust the price and compare at price for this product.',
      modalWidth: 'md',
      submitLabel: 'Save',
      form: [
        {
          name: 'price',
          kind: 'number',
          label: 'Price',
          required: true,
          prefix: '$',
          minValue: 0,
          maxValue: 99999999.99,
        },
        {
          name: 'oldPrice',
          kind: 'number',
          label: 'Compare at price',
          prefix: '$',
          minValue: 0,
          maxValue: 99999999.99,
        },
      ],
      fillForm: (record) => ({
        price: record?.price,
        oldPrice: record?.oldPrice,
      }),
      run: (ctx, record, data) => {
        if (!record) return;
        updateRecord(ctx, 'products', record.id, {
          price: num(data.price),
          oldPrice:
            data.oldPrice === null || data.oldPrice === undefined || data.oldPrice === ''
              ? null
              : num(data.oldPrice),
        });
      },
    },
    {
      name: 'adjust_stock',
      label: 'Adjust stock',
      icon: 'cube-transparent',
      color: 'info',
      modalIcon: 'adjustments-horizontal',
      modalDescription: 'Adjust the available stock quantity for this product.',
      modalWidth: 'md',
      submitLabel: 'Save',
      form: [
        {
          name: 'qty',
          kind: 'number',
          label: 'Quantity',
          required: true,
          integer: true,
        },
      ],
      fillForm: (record) => ({ qty: record?.qty }),
      run: (ctx, record, data) => {
        if (!record) return;
        updateRecord(ctx, 'products', record.id, { qty: num(data.qty) });
      },
    },
    blockedDeleteAction(),
  ],
  bulkActions: [
    {
      name: 'toggle_visibility',
      label: 'Toggle visibility',
      icon: 'o-eye',
      color: 'gray',
      form: [
        {
          name: 'isVisible',
          kind: 'toggle-buttons',
          label: 'Visibility',
          required: true,
          inline: true,
          options: [
            { value: '1', label: 'Visible' },
            { value: '0', label: 'Hidden' },
          ],
        },
      ],
      run: (ctx, _record, data, selected) => {
        const isVisible = data.isVisible === '1' || data.isVisible === 1 || data.isVisible === true;
        for (const record of selected ?? []) {
          updateRecord(ctx, 'products', record.id, { isVisible });
        }
      },
    },
    blockedDeleteAction(),
  ],
  tableDeleteBlocked: true,

  relationManagers: [commentsRelationManager],

  globalSearch: {
    attributes: (record, ctx) => [
      str(record.name),
      str(record.sku),
      ctx.rel('brands', record.brandId, 'name'),
    ],
    detail: (record, ctx) => {
      const brand = ctx.rel('brands', record.brandId, 'name');
      return brand ? { label: 'Brand', value: brand } : undefined;
    },
  },
};
