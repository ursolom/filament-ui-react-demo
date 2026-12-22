import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { TimesheetResource } from '../TimesheetResource';

/** CreateTimesheet page for the TimesheetResource resource. */
export function CreateTimesheet({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={TimesheetResource} ctx={ctx} />;
}
