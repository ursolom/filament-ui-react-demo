import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { EmployeeResource } from '../EmployeeResource';

/** ListEmployees page for the EmployeeResource resource. */
export function ListEmployees({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={EmployeeResource} ctx={ctx} />;
}
