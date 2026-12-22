import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { ShopCategoryResource } from '../ShopCategoryResource';

/** EditShopCategory page for the ShopCategoryResource resource. */
export function EditShopCategory({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={ShopCategoryResource} ctx={ctx} record={record!} />;
}
