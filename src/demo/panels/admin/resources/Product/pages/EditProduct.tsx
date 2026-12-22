import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { ProductResource } from '../ProductResource';

/** EditProduct page for the ProductResource resource. */
export function EditProduct({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={ProductResource} ctx={ctx} record={record!} />;
}
