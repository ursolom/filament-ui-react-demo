import { ResourceViewPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { ProjectResource } from '../ProjectResource';

/** ViewProject page for the ProjectResource resource. */
export function ViewProject({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceViewPage def={ProjectResource} ctx={ctx} record={record!} />;
}
