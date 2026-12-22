import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { ShopCategoryResource } from '../ShopCategoryResource';

/** ListShopCategories page for the ShopCategoryResource resource. */
export function ListShopCategories({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={ShopCategoryResource} ctx={ctx} />;
}
