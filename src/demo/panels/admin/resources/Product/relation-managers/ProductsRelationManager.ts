/** Products relation-manager factory shared by Brands and Shop Categories. */

import { productForm } from '../schemas/ProductFormSchema';
import {
  productColumns,
  productFilters,
} from '../tables/ProductsTable';
import {
  realDeleteAction,
  realBulkDeleteAction,
} from '../../shared/shop';
import {
  type DemoCtx,
  type DemoRecord,
  type RelationManagerDef,
} from '../../../../../types';

export function productsManager(
  rows: (ctx: DemoCtx, parent: DemoRecord) => DemoRecord[],
  createDefaults: (ctx: DemoCtx, parent: DemoRecord) => Record<string, unknown>,
  onCreate?: (ctx: DemoCtx, parent: DemoRecord, data: Record<string, unknown>) => void,
): RelationManagerDef {
  return {
    relationship: 'products',
    title: 'Products',
    collection: 'products',
    rows,
    columns: (ctx) => productColumns(ctx),
    filters: () => productFilters(),
    form: productForm(true),
    createDefaults,
    onCreate,
    canCreate: true,
    canEdit: true,
    canView: false,
    canDelete: true,
    defaultSort: { column: 'name', direction: 'asc' },
    recordActions: [realDeleteAction('products')],
    bulkActions: [realBulkDeleteAction('products')],
  };
}
