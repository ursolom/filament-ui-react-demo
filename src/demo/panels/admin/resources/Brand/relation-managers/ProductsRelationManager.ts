/** Products relation manager for Brands (hasMany via brandId). */

import { productsManager } from '../../Product/relation-managers/ProductsRelationManager';
import { productCreateDefaults } from '../../Product/schemas/ProductFormSchema';
import { type RelationManagerDef } from '../../../../../types';

export const brandProductsRelationManager: RelationManagerDef = productsManager(
  (ctx, parent) =>
    ctx.all('products').filter((product) => product.brandId === parent.id),
  (_ctx, parent) => ({ ...productCreateDefaults(), brandId: parent.id }),
);
