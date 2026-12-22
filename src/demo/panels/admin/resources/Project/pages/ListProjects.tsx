import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { ProjectResource } from '../ProjectResource';

/** ListProjects page for the ProjectResource resource. */
export function ListProjects({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={ProjectResource} ctx={ctx} />;
}
