/** Products relation manager for Shop Categories (belongsToMany). */

import { productsManager } from '../../Product/relation-managers/ProductsRelationManager';
import { productCreateDefaults } from '../../Product/schemas/ProductFormSchema';
import { createRecord } from '../../shared/shop';
import { type RelationManagerDef } from '../../../../../types';

export const categoryProductsRelationManager: RelationManagerDef = productsManager(
  (ctx, parent) =>
    ctx
      .all('products')
      .filter(
        (product) =>
          Array.isArray(product.categoryIds) &&
          (product.categoryIds as string[]).includes(parent.id),
      ),
  () => productCreateDefaults(),
  // Creating a product here attaches it to this category
  // (INFERRED — standard belongsToMany relation-manager create;
  // the form's required categories multi-select still applies).
  (ctx, parent, data) => {
    const categoryIds = Array.isArray(data.categoryIds)
      ? (data.categoryIds as string[])
      : [];
    createRecord(ctx, 'products', {
      ...productCreateDefaults(),
      ...data,
      categoryIds: categoryIds.includes(parent.id)
        ? categoryIds
        : [...categoryIds, parent.id],
    });
  },
);
