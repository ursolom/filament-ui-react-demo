import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { DepartmentResource } from '../DepartmentResource';

/** ManageDepartments page for the DepartmentResource resource. */
export function ManageDepartments({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={DepartmentResource} ctx={ctx} />;
}
