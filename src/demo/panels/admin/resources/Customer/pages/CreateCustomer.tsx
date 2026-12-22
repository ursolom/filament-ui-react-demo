import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { CustomerResource } from '../CustomerResource';

/** CreateCustomer page for the CustomerResource resource. */
export function CreateCustomer({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={CustomerResource} ctx={ctx} />;
}
