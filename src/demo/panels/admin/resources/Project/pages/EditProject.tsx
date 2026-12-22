import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { ProjectResource } from '../ProjectResource';

/** EditProject page for the ProjectResource resource. */
export function EditProject({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={ProjectResource} ctx={ctx} record={record!} />;
}
