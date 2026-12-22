import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { TimesheetResource } from '../TimesheetResource';

/** ListTimesheets page for the TimesheetResource resource. */
export function ListTimesheets({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={TimesheetResource} ctx={ctx} />;
}
