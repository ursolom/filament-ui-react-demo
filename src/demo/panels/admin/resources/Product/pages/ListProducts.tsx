import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { ProductResource } from '../ProductResource';

/** ListProducts page for the ProductResource resource. */
export function ListProducts({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={ProductResource} ctx={ctx} />;
}
