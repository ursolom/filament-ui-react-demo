import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { BrandResource } from '../BrandResource';

/** ListBrands page for the BrandResource resource. */
export function ListBrands({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={BrandResource} ctx={ctx} />;
}
