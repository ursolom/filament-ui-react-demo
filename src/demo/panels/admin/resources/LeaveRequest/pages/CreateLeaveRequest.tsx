import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { LeaveRequestResource } from '../LeaveRequestResource';

/** CreateLeaveRequest page for the LeaveRequestResource resource. */
export function CreateLeaveRequest({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={LeaveRequestResource} ctx={ctx} />;
}
