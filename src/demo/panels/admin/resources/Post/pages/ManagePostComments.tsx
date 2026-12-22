import { ResourceManageRelatedPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { PostResource } from '../PostResource';

/** ManagePostComments page for the PostResource resource. */
export function ManagePostComments({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceManageRelatedPage def={PostResource} ctx={ctx} record={record!} />;
}
