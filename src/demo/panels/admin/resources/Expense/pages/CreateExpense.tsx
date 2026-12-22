import { ResourceCreatePage } from '../../../../../engine';
import type { DemoCtx } from '../../../../../types';
import { ExpenseResource } from '../ExpenseResource';

/** CreateExpense page for the ExpenseResource resource. */
export function CreateExpense({ ctx }: { ctx: DemoCtx }) {
  return <ResourceCreatePage def={ExpenseResource} ctx={ctx} />;
}
