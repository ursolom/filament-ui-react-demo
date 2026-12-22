import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { OrderResource } from '../OrderResource';

/** ListOrders page for the OrderResource resource. */
export function ListOrders({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={OrderResource} ctx={ctx} />;
}
