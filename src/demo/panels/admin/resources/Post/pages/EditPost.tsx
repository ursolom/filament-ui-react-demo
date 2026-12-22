import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { PostResource } from '../PostResource';

/** EditPost page for the PostResource resource. */
export function EditPost({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={PostResource} ctx={ctx} record={record!} />;
}
