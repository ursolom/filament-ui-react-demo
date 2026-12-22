import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { EmployeeResource } from '../EmployeeResource';

/** CreateEmployee page for the EmployeeResource resource. */
export function CreateEmployee({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={EmployeeResource} ctx={ctx} />;
}
