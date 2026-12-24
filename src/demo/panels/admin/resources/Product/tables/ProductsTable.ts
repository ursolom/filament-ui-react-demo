/** Product table columns/filters, reused by the products relation manager. */

import { medium } from '../../shared/shop';
import { resolveStoredFileUrl } from '../../../../../lib/resumable-upload';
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
      // Official column shares at 1056px (recapture: Image 76 /
      // Name 199 / Brand 240 / Visibility 119 / Price 92 /
      // SKU 99 / Quantity 122).
      width: '7.2%',
      // Collection `product-images`, thumb conversion; alt "Edit {name}".
      // Seeded images are deterministic picsum URLs; an uploaded
      // image is a storage key resolving to the auth-scoped
      // preview route. Legacy placeholder paths and missing
      // images fall back to the seeded URL.
      getState: (record) => {
        const first = Array.isArray(record.images)
          ? record.images[0]
          : undefined;
        return (
          resolveStoredFileUrl(first) ??
          `https://picsum.photos/seed/${record.id}/80/80`
        );
      },
    },
    {
      name: 'name',
      label: 'Name',
      width: '18.8%',
      sortable: true,
      searchable: true,
      formatState: medium,
    },
    {
      name: 'brandId',
      label: 'Brand',
      width: '22.7%',
      sortable: true,
      searchable: true,
      toggleable: true,
      getState: (record) => ctx.rel('brands', record.brandId, 'name'),
    },
    {
      name: 'isVisible',
      kind: 'icon',
      label: 'Visibility',
      width: '11.3%',
      boolean: true,
      sortable: true,
      toggleable: true,
    },
    {
      name: 'price',
      label: 'Price',
      width: '8.7%',
      money: 'USD',
      alignment: 'end',
      sortable: true,
      searchable: true,
    },
    {
      name: 'sku',
      label: 'SKU',
      width: '9.4%',
      copyable: true,
      sortable: true,
      searchable: true,
      toggleable: true,
    },
    {
      name: 'qty',
      label: 'Quantity',
      width: '11.6%',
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
