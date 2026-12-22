import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { BrandResource } from '../BrandResource';

/** EditBrand page for the BrandResource resource. */
export function EditBrand({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={BrandResource} ctx={ctx} record={record!} />;
}
