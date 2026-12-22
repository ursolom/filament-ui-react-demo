/** Task workflow and bulk actions (table + Project relation manager). */

import {
  enumOptions,
  enumLabel,
  num,
  blockedDeleteAction,
} from '../../shared/projects';
import { type DemoActionDef } from '../../../../../types';
import {
  TASK_PRIORITY,
  TASK_STATUS,
  type TaskPriority,
  type TaskStatus,
} from 'filament-ui-react/state';

export const taskWorkflowActions = (): DemoActionDef[] => [
  {
    name: 'start',
    label: 'Start',
    icon: 'play',
    color: 'success',
    hidden: (record) => record?.status !== 'backlog' && record?.status !== 'todo',
    run: (ctx, record) => {
      if (!record) return;
      ctx.store.update('tasks', record.id, { status: 'in_progress' });
      ctx.toast({ title: 'Task started', status: 'success' });
    },
  },
  {
    name: 'send_to_review',
    label: 'Send to review',
    icon: 'eye',
    color: 'info',
    hidden: (record) => record?.status !== 'in_progress',
    run: (ctx, record) => {
      if (!record) return;
      ctx.store.update('tasks', record.id, { status: 'in_review' });
      ctx.toast({ title: 'Task sent to review', status: 'success' });
    },
  },
  {
    name: 'complete',
    label: 'Complete',
    icon: 'check-circle',
    color: 'success',
    hidden: (record) => record?.status !== 'in_progress' && record?.status !== 'in_review',
    modalWidth: 'md',
    submitLabel: 'Complete',
    form: [
      {
        name: 'actualHours',
        kind: 'number',
        label: 'Actual hours',
        step: 0.5,
        minValue: 0,
        maxValue: 99999.9,
        suffix: 'hours',
      },
    ],
    fillForm: (record) => ({ actualHours: record?.actualHours }),
    run: (ctx, record, data) => {
      if (!record) return;
      ctx.store.update('tasks', record.id, {
        status: 'completed',
        completedAt: new Date().toISOString(),
        actualHours: num(data.actualHours),
      });
      ctx.toast({ title: 'Task completed', status: 'success' });
    },
  },
  {
    name: 'assign',
    label: 'Assign',
    icon: 'user-plus',
    modalWidth: 'md',
    submitLabel: 'Assign',
    form: [
      {
        name: 'assignedTo',
        kind: 'select',
        label: 'Assigned to',
        required: true,
        searchable: true,
        relation: { collection: 'employees', labelField: 'name' },
      },
    ],
    run: (ctx, record, data) => {
      if (!record) return;
      // No notification, no color set (project-tasks.md §4).
      ctx.store.update('tasks', record.id, { assignedTo: String(data.assignedTo) });
    },
  },
  {
    name: 'set_priority',
    label: 'Set priority',
    icon: 'flag',
    modalWidth: 'md',
    submitLabel: 'Save',
    form: [
      {
        name: 'priority',
        kind: 'toggle-buttons',
        label: 'Priority',
        required: true,
        inline: true,
        options: enumOptions(TASK_PRIORITY),
      },
    ],
    // Not pre-filled in source (project-tasks.md §4/§9).
    fillForm: () => ({}),
    run: (ctx, record, data) => {
      if (!record) return;
      ctx.store.update('tasks', record.id, { priority: data.priority as TaskPriority });
    },
  },
  {
    name: 'replicate',
    label: 'Replicate',
    icon: 'document-duplicate',
    requiresConfirmation: true,
    run: (ctx, record) => {
      if (!record) return;
      // Excludes id, completed_at, actual_hours, sort (project-tasks.md §4);
      // status/priority/labels copied as-is. State types actualHours/sort as
      // numbers, so the excluded values reset to 0 instead of null.
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = record;
      ctx.store.create('tasks', {
        ...rest,
        completedAt: null,
        actualHours: 0,
        sort: 0,
      } as never);
    },
  },
];

export const taskBulkActions = (): DemoActionDef[] => [
  {
    name: 'set_status',
    label: 'Set status',
    icon: 'arrow-path-rounded-square',
    color: 'gray',
    form: [
      {
        name: 'status',
        kind: 'toggle-buttons',
        label: 'Status',
        required: true,
        inline: true,
        options: enumOptions(TASK_STATUS),
      },
    ],
    run: (ctx, _record, data, selected) => {
      const rows = selected ?? [];
      // Bulk set_status does not stamp completed_at (project-tasks.md §7).
      for (const row of rows) {
        ctx.store.update('tasks', row.id, { status: data.status as TaskStatus });
      }
      ctx.toast({
        title: `Updated ${rows.length} tasks to ${enumLabel(TASK_STATUS, data.status)}`,
        status: 'success',
      });
    },
  },
  {
    name: 'assign',
    label: 'Assign',
    icon: 'user-plus',
    color: 'info',
    form: [
      {
        name: 'assignedTo',
        kind: 'select',
        label: 'Assigned to',
        required: true,
        searchable: true,
        relation: { collection: 'employees', labelField: 'name' },
      },
    ],
    run: (ctx, _record, data, selected) => {
      // No toast (project-tasks.md §4).
      for (const row of selected ?? []) {
        ctx.store.update('tasks', row.id, { assignedTo: String(data.assignedTo) });
      }
    },
  },
  blockedDeleteAction(),
];
