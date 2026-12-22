import { ResourceViewPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { PostResource } from '../PostResource';

/** ViewPost page for the PostResource resource. */
export function ViewPost({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceViewPage def={PostResource} ctx={ctx} record={record!} />;
}
