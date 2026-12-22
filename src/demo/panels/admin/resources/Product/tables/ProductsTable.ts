/** Product table columns/filters, reused by the products relation manager. */

import { medium } from '../../shared/shop';
import {
  type DemoCtx,
  type DemoRecord,
} from '../../../../../types';
import {
  type ColumnDef,
  type FilterDef,
} from 'filament-ui-react/components/tables';

export function productColumns(ctx: DemoCtx): ColumnDef<DemoRecord>[] {
  return [
    {
      name: 'images',
      kind: 'image',
      label: 'Image',
      // Collection `product-images`, thumb conversion; alt "Edit {name}".
      // Seeded images are deterministic picsum URLs; legacy local
      // placeholder paths (pre-migration storage) and missing images
      // fall back to the same seeded URL. The image cell itself
      // renders a fallback tile if the URL fails to load.
      getState: (record) => {
        const first = Array.isArray(record.images)
          ? record.images[0]
          : undefined;
        return typeof first === 'string' &&
          first !== '' &&
          !first.startsWith('/images/')
          ? first
          : `https://picsum.photos/seed/${record.id}/80/80`;
      },
    },
    {
      name: 'name',
      label: 'Name',
      sortable: true,
      searchable: true,
      formatState: medium,
    },
    {
      name: 'brandId',
      label: 'Brand',
      sortable: true,
      searchable: true,
      toggleable: true,
      getState: (record) => ctx.rel('brands', record.brandId, 'name'),
    },
    {
      name: 'isVisible',
      kind: 'icon',
      label: 'Visibility',
      boolean: true,
      sortable: true,
      toggleable: true,
    },
    {
      name: 'price',
      label: 'Price',
      money: 'USD',
      alignment: 'end',
      sortable: true,
      searchable: true,
    },
    {
      name: 'sku',
      label: 'SKU',
      copyable: true,
      sortable: true,
      searchable: true,
      toggleable: true,
    },
    {
      name: 'qty',
      label: 'Quantity',
      numeric: true,
      alignment: 'end',
      sortable: true,
      searchable: true,
      toggleable: true,
    },
    {
      name: 'securityStock',
      label: 'Security stock',
      numeric: true,
      alignment: 'end',
      sortable: true,
      searchable: true,
      toggleable: true,
      toggledHiddenByDefault: true,
    },
    {
      name: 'publishedAt',
      label: 'Publishing date',
      date: true,
      sortable: true,
      toggleable: true,
      toggledHiddenByDefault: true,
    },
  ];
}

/** Single QueryBuilder filter, exactly the 14 documented constraints. */
export function productFilters(): FilterDef<DemoRecord>[] {
  return [
    {
      name: 'queryBuilder',
      kind: 'query-builder',
      label: 'Query builder',
      constraints: [
        { name: 'name', label: 'Name', type: 'text' },
        { name: 'slug', label: 'Slug', type: 'text' },
        { name: 'sku', label: 'SKU (Stock Keeping Unit)', type: 'text' },
        { name: 'barcode', label: 'Barcode (ISBN, UPC, GTIN, etc.)', type: 'text' },
        { name: 'description', label: 'Description', type: 'text' },
        { name: 'oldPrice', label: 'Compare at price', type: 'number' },
        { name: 'price', label: 'Price', type: 'number' },
        { name: 'cost', label: 'Cost per item', type: 'number' },
        { name: 'qty', label: 'Quantity', type: 'number' },
        { name: 'securityStock', label: 'Security stock', type: 'number' },
        { name: 'isVisible', label: 'Visibility', type: 'boolean' },
        { name: 'featured', label: 'Featured', type: 'boolean' },
        { name: 'backorder', label: 'Backorder', type: 'boolean' },
        { name: 'requiresShipping', label: 'Requires shipping', type: 'boolean' },
        { name: 'publishedAt', label: 'Publishing date', type: 'date' },
      ],
    },
  ];
}

/**
 * Products relation manager shared by Brands (hasMany via brandId) and
 * Categories (belongsToMany via categoryIds): full product form (brand
 * select hidden) and table, but record/bulk deletes are REAL here,
 * unlike the blocked deletes on the Products list.
 */
