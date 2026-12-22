/** Expense workflow actions shared by the table and view header. */

import {
  num,
  str,
  nowIso,
} from '../../shared/hr';
import { type DemoActionDef } from '../../../../../types';

/* Workflow actions (§2), shared by table and view header. */

export function expenseSubmitAction(): DemoActionDef {
  return {
    name: 'submit',
    label: 'Submit',
    icon: 'o-paper-airplane',
    color: 'info',
    requiresConfirmation: true,
    hidden: (record) => record?.status !== 'draft',
    run: (ctx, record) => {
      if (!record) return;
      if (num(record.totalAmount) <= 0) {
        ctx.toast({
          title: 'Cannot submit an expense with no amount',
          status: 'danger',
        });
        return;
      }
      ctx.store.update('expenses', record.id, {
        status: 'submitted',
        submittedAt: nowIso(),
      });
      ctx.toast({
        title: `Expense ${str(record.expenseNumber)} submitted for approval`,
        status: 'success',
      });
    },
  };
}

export function expenseApproveAction(): DemoActionDef {
  return {
    name: 'approve',
    label: 'Approve',
    icon: 'o-check',
    color: 'success',
    requiresConfirmation: true,
    hidden: (record) => record?.status !== 'submitted',
    run: (ctx, record) => {
      if (!record) return;
      // approvedBy is never set by any action in source (§5).
      ctx.store.update('expenses', record.id, {
        status: 'approved',
        approvedAt: nowIso(),
      });
      ctx.toast({ title: 'Expense approved', status: 'success' });
    },
  };
}

export function expenseRejectAction(): DemoActionDef {
  return {
    name: 'reject',
    label: 'Reject',
    icon: 'o-x-mark',
    color: 'danger',
    modalWidth: 'md',
    submitLabel: 'Reject',
    hidden: (record) => record?.status !== 'submitted',
    form: [
      {
        name: 'rejectionReason',
        kind: 'textarea',
        label: 'Reason for rejection',
        required: true,
      },
    ],
    run: (ctx, record, data) => {
      if (!record) return;
      ctx.store.update('expenses', record.id, {
        status: 'rejected',
        notes: str(data.rejectionReason),
      });
      ctx.toast({ title: 'Expense rejected', status: 'danger' });
    },
  };
}

export function expenseReimburseAction(): DemoActionDef {
  return {
    name: 'reimburse',
    label: 'Reimburse',
    icon: 'o-banknotes',
    color: 'success',
    requiresConfirmation: true,
    hidden: (record) => record?.status !== 'approved',
    run: (ctx, record) => {
      if (!record) return;
      ctx.store.update('expenses', record.id, { status: 'reimbursed' });
      ctx.toast({ title: 'Expense reimbursed', status: 'success' });
    },
  };
}

export function expenseFlagAction(): DemoActionDef {
  return {
    // Always visible, from any status (§2).
    name: 'flag',
    label: 'Flag',
    icon: 'o-flag',
    color: 'warning',
    modalWidth: 'md',
    submitLabel: 'Flag',
    form: [
      {
        name: 'flagReason',
        kind: 'textarea',
        label: 'Reason for flagging',
        required: true,
      },
    ],
    run: (ctx, record, data) => {
      if (!record) return;
      ctx.store.update('expenses', record.id, {
        status: 'draft',
        notes: str(data.flagReason),
      });
      ctx.toast({
        title: 'Expense flagged and returned to draft',
        status: 'warning',
      });
    },
  };
}
