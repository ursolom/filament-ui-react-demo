import { ResourceListPage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { ExpenseResource } from '../ExpenseResource';

/** ListExpenses page for the ExpenseResource resource. */
export function ListExpenses({ ctx }: { ctx: DemoCtx }) {
  return <ResourceListPage def={ExpenseResource} ctx={ctx} />;
}
