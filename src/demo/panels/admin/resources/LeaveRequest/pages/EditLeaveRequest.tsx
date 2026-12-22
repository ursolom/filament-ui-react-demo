import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { LeaveRequestResource } from '../LeaveRequestResource';

/** EditLeaveRequest page for the LeaveRequestResource resource. */
export function EditLeaveRequest({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={LeaveRequestResource} ctx={ctx} record={record!} />;
}
