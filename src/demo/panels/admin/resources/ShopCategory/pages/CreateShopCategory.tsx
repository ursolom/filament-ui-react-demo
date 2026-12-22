import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { ShopCategoryResource } from '../ShopCategoryResource';

/** CreateShopCategory page for the ShopCategoryResource resource. */
export function CreateShopCategory({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={ShopCategoryResource} ctx={ctx} />;
}
