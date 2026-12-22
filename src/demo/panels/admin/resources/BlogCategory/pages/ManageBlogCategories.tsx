import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { BlogCategoryResource } from '../BlogCategoryResource';

/** ManageBlogCategories page for the BlogCategoryResource resource. */
export function ManageBlogCategories({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={BlogCategoryResource} ctx={ctx} />;
}
