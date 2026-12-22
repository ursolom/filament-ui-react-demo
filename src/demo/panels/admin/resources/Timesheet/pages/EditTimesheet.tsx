import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { TimesheetResource } from '../TimesheetResource';

/** EditTimesheet page for the TimesheetResource resource. */
export function EditTimesheet({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={TimesheetResource} ctx={ctx} record={record!} />;
}
