import { ResourceViewPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { LeaveRequestResource } from '../LeaveRequestResource';

/** ViewLeaveRequest page for the LeaveRequestResource resource. */
export function ViewLeaveRequest({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceViewPage def={LeaveRequestResource} ctx={ctx} record={record!} />;
}
