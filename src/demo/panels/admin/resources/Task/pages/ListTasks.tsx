import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { TaskResource } from '../TaskResource';

/** ListTasks page for the TaskResource resource. */
export function ListTasks({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={TaskResource} ctx={ctx} />;
}
