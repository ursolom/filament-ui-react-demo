import { ResourceViewPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { ExpenseResource } from '../ExpenseResource';

/** ViewExpense page for the ExpenseResource resource. */
export function ViewExpense({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceViewPage def={ExpenseResource} ctx={ctx} record={record!} />;
}
