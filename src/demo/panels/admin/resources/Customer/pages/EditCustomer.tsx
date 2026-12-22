import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { CustomerResource } from '../CustomerResource';

/** EditCustomer page for the CustomerResource resource. */
export function EditCustomer({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={CustomerResource} ctx={ctx} record={record!} />;
}
