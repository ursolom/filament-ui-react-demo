import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { OrderResource } from '../OrderResource';

/** CreateOrder page for the OrderResource resource. */
export function CreateOrder({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={OrderResource} ctx={ctx} />;
}
