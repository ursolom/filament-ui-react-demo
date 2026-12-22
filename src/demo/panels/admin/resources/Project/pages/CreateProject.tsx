import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { ProjectResource } from '../ProjectResource';

/** CreateProject page for the ProjectResource resource. */
export function CreateProject({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={ProjectResource} ctx={ctx} />;
}
