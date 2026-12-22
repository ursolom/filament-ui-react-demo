import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { EmployeeResource } from '../EmployeeResource';

/** EditEmployee page for the EmployeeResource resource. */
export function EditEmployee({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={EmployeeResource} ctx={ctx} record={record!} />;
}
