import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { LeaveRequestResource } from '../LeaveRequestResource';

/** ListLeaveRequests page for the LeaveRequestResource resource. */
export function ListLeaveRequests({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={LeaveRequestResource} ctx={ctx} />;
}
