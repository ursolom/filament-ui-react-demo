import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { ProductResource } from '../ProductResource';

/** CreateProduct page for the ProductResource resource. */
export function CreateProduct({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={ProductResource} ctx={ctx} />;
}
