/** Tasks table columns/filters, reused project-scoped by the Project manager. */

import {
  enumOptions,
  badgeColumn,
  relationFilterOptions,
} from '../../shared/projects';
import {
  type DemoCtx,
  type DemoRecord,
} from '../../../../../types';
import {
  type ColumnDef,
  type FilterDef,
  type GroupDef,
} from 'filament-ui-react/components/tables';
import {
  TASK_PRIORITY,
  TASK_STATUS,
  enumLabel,
} from 'filament-ui-react/state';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-014 — Tasks (table reused project-scoped, §5.1)       */
/* ------------------------------------------------------------------ */

/**
 * Full Tasks table columns; `projectScoped` removes the project column
 * (project-tasks.md §4, projects.md §5.1).
 */
export const taskColumns = (ctx: DemoCtx, projectScoped: boolean): ColumnDef<DemoRecord>[] => [
  {
    name: 'title',
    label: 'Title',
    sortable: true,
    searchable: true,
    limit: 40,
  },
  ...(projectScoped
    ? []
    : [
        {
          name: 'projectId',
          label: 'Project',
          sortable: true,
          searchable: true,
          getState: (record: DemoRecord) => ctx.rel('projects', record.projectId, 'name'),
        } satisfies ColumnDef<DemoRecord>,
      ]),
  {
    name: 'assignedTo',
    label: 'Assignee',
    sortable: true,
    searchable: true,
    toggleable: true,
    placeholder: 'Unassigned',
    getState: (record) => ctx.rel('employees', record.assignedTo, 'name') || null,
  },
  badgeColumn('status', 'Status', TASK_STATUS),
  badgeColumn('priority', 'Priority', TASK_PRIORITY),
  {
    name: 'estimatedHours',
    label: 'Estimated hours',
    numeric: true,
    alignment: 'end',
    sortable: true,
    toggleable: true,
  },
  { name: 'dueDate', label: 'Due date', date: true, sortable: true, toggleable: true },
];

export const taskFilters = (ctx: DemoCtx, projectScoped: boolean): FilterDef<DemoRecord>[] => [
  { name: 'status', kind: 'select', label: 'Status', options: enumOptions(TASK_STATUS) },
  { name: 'priority', kind: 'select', label: 'Priority', options: enumOptions(TASK_PRIORITY) },
  ...(projectScoped
    ? []
    : [
        {
          name: 'project',
          kind: 'select',
          label: 'Project',
          attribute: 'projectId',
          options: relationFilterOptions(ctx, 'projects'),
        } satisfies FilterDef<DemoRecord>,
      ]),
  {
    name: 'assignee',
    kind: 'select',
    label: 'Assignee',
    attribute: 'assignedTo',
    options: relationFilterOptions(ctx, 'employees'),
  },
];

/**
 * Grouping (project-tasks.md §4): project.name "Project" (omitted when
 * scoped), status, priority, assignee.name "Assignee".
 * User-selectable, none applied by default, not collapsible.
 */
export const taskGroups = (
  ctx: DemoCtx,
  projectScoped: boolean,
): GroupDef<DemoRecord>[] => [
  ...(projectScoped
    ? []
    : [
        {
          name: 'project.name',
          label: 'Project',
          getValue: (record: DemoRecord) =>
            ctx.rel('projects', record.projectId, 'name') || null,
        } satisfies GroupDef<DemoRecord>,
      ]),
  {
    name: 'status',
    label: 'Status',
    getTitle: (value) => enumLabel(TASK_STATUS, String(value) as never),
  },
  {
    name: 'priority',
    label: 'Priority',
    getTitle: (value) => enumLabel(TASK_PRIORITY, String(value) as never),
  },
  {
    name: 'assignee.name',
    label: 'Assignee',
    getValue: (record) =>
      ctx.rel('employees', record.assignedTo, 'name') || null,
  },
];

/**
 * Overdue highlighting (project-tasks.md §4): rows not completed with a
 * past due_date get bg-danger-50 dark:bg-danger-950/50.
 */
export function taskRecordClasses(
  record: DemoRecord,
  today: string = new Date().toISOString().slice(0, 10),
): string | undefined {
  const due = record.dueDate ? String(record.dueDate).slice(0, 10) : null;
  return record.status !== 'completed' && due !== null && due < today
    ? 'fi-record-danger'
    : undefined;
}

/** Workflow record actions (project-tasks.md §4), in documented order. */
