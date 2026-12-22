import { ResourceEditPage } from '../../../../../engine';
import type { DemoCtx, DemoRecord } from '../../../../../types';
import { ExpenseResource } from '../ExpenseResource';

/** EditExpense page for the ExpenseResource resource. */
export function EditExpense({ ctx, record }: { ctx: DemoCtx; record?: DemoRecord }) {
  return <ResourceEditPage def={ExpenseResource} ctx={ctx} record={record!} />;
}
