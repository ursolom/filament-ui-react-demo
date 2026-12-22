import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { CustomerResource } from '../CustomerResource';

/** ListCustomers page for the CustomerResource resource. */
export function ListCustomers({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={CustomerResource} ctx={ctx} />;
}
