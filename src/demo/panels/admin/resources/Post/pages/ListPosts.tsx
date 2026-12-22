import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { PostResource } from '../PostResource';

/** ListPosts page for the PostResource resource. */
export function ListPosts({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={PostResource} ctx={ctx} />;
}
