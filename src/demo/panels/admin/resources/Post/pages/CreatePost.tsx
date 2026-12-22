import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { PostResource } from '../PostResource';

/** CreatePost page for the PostResource resource. */
export function CreatePost({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={PostResource} ctx={ctx} />;
}
