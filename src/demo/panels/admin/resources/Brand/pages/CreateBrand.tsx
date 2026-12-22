import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { BrandResource } from '../BrandResource';

/** CreateBrand page for the BrandResource resource. */
export function CreateBrand({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={BrandResource} ctx={ctx} />;
}
