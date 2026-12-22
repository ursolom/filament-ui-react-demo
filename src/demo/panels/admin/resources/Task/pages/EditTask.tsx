import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { TaskResource } from '../TaskResource';

/** EditTask page for the TaskResource resource. */
export function EditTask({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={TaskResource} ctx={ctx} record={record!} />;
}
