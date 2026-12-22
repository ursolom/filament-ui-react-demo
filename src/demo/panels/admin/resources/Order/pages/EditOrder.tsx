import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { OrderResource } from '../OrderResource';

/** EditOrder page for the OrderResource resource. */
export function EditOrder({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={OrderResource} ctx={ctx} record={record!} />;
}
