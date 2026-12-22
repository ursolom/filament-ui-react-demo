import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { AuthorResource } from '../AuthorResource';

/** ManageAuthors page for the AuthorResource resource. */
export function ManageAuthors({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={AuthorResource} ctx={ctx} />;
}
