import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { TaskResource } from '../TaskResource';

/** CreateTask page for the TaskResource resource. */
export function CreateTask({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={TaskResource} ctx={ctx} />;
}
