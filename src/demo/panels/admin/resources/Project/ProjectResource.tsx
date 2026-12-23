/** DEMO-RESOURCE-013 — Projects resource descriptor. */

import { projectWorkflowActions } from './actions/project-workflow-actions';
import { projectTasksRelationManager } from './relation-managers/TasksRelationManager';
import { projectTimesheetsRelationManager } from './relation-managers/TimesheetsRelationManager';
import {
  ProjectStatsWidget,
  ProjectStatsQuery,
} from './widgets/ProjectStatsWidget';
import {
  enumOptions,
  enumColor,
  enumLabel,
  enumIcon,
  badgeColumn,
  relationFilterOptions,
  num,
  slugify,
  blockedDeleteAction,
  editAction,
} from '../shared/projects';
import {
  type DemoRecord,
  type ResourceDef,
} from '../../../../types';
import {
  PROJECT_STATUS,
  TASK_PRIORITY,
} from 'filament-ui-react/state';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-013 — Projects                                        */
/* ------------------------------------------------------------------ */

/**
 * Progress per projects.md §4/§6: actual/estimated × 100 rounded, 0% when
 * estimated is 0. (selectors.projectProgress is task-completion based and
 * marked TODO-VERIFY there; the verified spec formula is used instead.)
 */
const projectProgressPercent = (record: DemoRecord): number =>
  num(record.estimatedHours) > 0
    ? Math.round((num(record.actualHours) / num(record.estimatedHours)) * 100)
    : 0;

/** Progress cell: bar (clamped to the track) plus the exact percent. */
const renderProgress = (value: unknown) => {
  const percent = num(value);
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <span className="fi-demo-progress">
      <span
        className="fi-demo-progress-track"
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Progress"
      >
        <span
          className="fi-demo-progress-fill"
          style={{ inlineSize: `${clamped}%` }}
        />
      </span>
      <span className="fi-demo-progress-label">{percent}%</span>
    </span>
  );
};

/** Workflow actions shared by the view header and the table (projects.md §2/§4). */

/* ------------------------------------------------------------------ */
/* Resources                                                           */
/* ------------------------------------------------------------------ */

export const ProjectResource: ResourceDef = {
  id: 'DEMO-RESOURCE-013',
  slug: 'projects',
  collection: 'projects',
  label: 'Projects',
  modelLabel: 'Project',
  recordTitleField: 'name',
  archetype: 'full-view',
  form: {
    sections: [
      {
        // Tab "Overview" (projects.md §3.1), columns(2).
        columns: 2,
        fields: [
          {
            name: 'name',
            kind: 'text',
            label: 'Name',
            required: true,
            maxLength: 255,
            // live(onBlur), create-only slug auto-fill.
            onChangeDerive: (value, _data, operation) =>
              operation === 'create' ? { slug: slugify(value) } : null,
          },
          {
            name: 'slug',
            kind: 'text',
            label: 'Slug',
            required: true,
            disabled: true,
            maxLength: 255,
            unique: true,
          },
          { name: 'description', kind: 'rich', label: 'Description', span: 'full' },
          {
            name: 'departmentId',
            kind: 'select',
            label: 'Department',
            searchable: true,
            relation: { collection: 'departments', labelField: 'name' },
          },
          {
            name: 'status',
            kind: 'toggle-buttons',
            label: 'Status',
            required: true,
            inline: true,
            defaultValue: 'planning',
            options: enumOptions(PROJECT_STATUS),
          },
          {
            name: 'priority',
            kind: 'toggle-buttons',
            label: 'Priority',
            required: true,
            inline: true,
            defaultValue: 'medium',
            options: enumOptions(TASK_PRIORITY),
          },
          { name: 'color', kind: 'color', label: 'Color' },
          { name: 'startDate', kind: 'date', label: 'Start date', required: true },
          {
            name: 'endDate',
            kind: 'date',
            label: 'End date',
            // minDate(start_date)
            validate: (value, data) =>
              value && data.startDate && String(value) < String(data.startDate)
                ? 'The end date must be a date after or equal to start date.'
                : null,
          },
        ],
      },
      {
        // Tab "Plan" (projects.md §3.1): Builder, hidden label, full span.
        // Block inner field names are camelCase translations of the spec's
        // snake_case (target_date -> targetDate); state `plan` shape is
        // TODO-VERIFY in src/state/types.ts.
        fields: [
          {
            name: 'plan',
            kind: 'builder',
            label: 'Plan',
            hiddenLabel: true,
            span: 'full',
            defaultValue: [],
            blocks: [
              {
                type: 'milestone',
                label: 'Milestone',
                icon: 'flag',
                fields: [
                  { name: 'title', kind: 'text', label: 'Title', required: true },
                  { name: 'targetDate', kind: 'date', label: 'Target date', required: true },
                  { name: 'description', kind: 'textarea', label: 'Description', rows: 2 },
                ],
              },
              {
                type: 'task_group',
                label: 'Task group',
                icon: 'list-bullet',
                fields: [
                  { name: 'title', kind: 'text', label: 'Title', required: true },
                  {
                    name: 'assignee',
                    kind: 'select',
                    label: 'Assignee',
                    // All employees pluck(name, id); not searchable in source.
                    options: (ctx) =>
                      ctx
                        .all('employees')
                        .map((r) => ({ value: r.id, label: String(r.name ?? r.id) })),
                  },
                  {
                    name: 'tasks',
                    kind: 'tags',
                    label: 'Tasks',
                    placeholder: 'Add tasks',
                  },
                ],
              },
              {
                type: 'checkpoint',
                label: 'Checkpoint',
                icon: 'check-circle',
                fields: [
                  { name: 'title', kind: 'text', label: 'Title', required: true },
                  { name: 'date', kind: 'date', label: 'Date', required: true },
                  {
                    name: 'status',
                    kind: 'select',
                    label: 'Status',
                    options: [
                      { value: 'pending', label: 'Pending' },
                      { value: 'passed', label: 'Passed' },
                      { value: 'failed', label: 'Failed' },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
      {
        // Tab "Budget" (projects.md §3.1), columns(2). spent/actual_hours
        // are disabled + dehydrated; nothing in source updates them
        // (UNVERIFIED for seed/observer updates — TODO-VERIFY).
        columns: 2,
        fields: [
          {
            name: 'budget',
            kind: 'number',
            label: 'Budget',
            required: true,
            prefix: '$',
          step: 0.01,
            minValue: 0,
            maxValue: 9999999999.99,
            defaultValue: 0,
          },
          {
            name: 'spent',
            kind: 'number',
            label: 'Spent',
            required: true,
            prefix: '$',
          step: 0.01,
            minValue: 0,
            maxValue: 9999999999.99,
            disabled: true,
            defaultValue: 0,
          },
          {
            name: 'estimatedHours',
            kind: 'number',
            label: 'Estimated hours',
            required: true,
            suffix: 'hours',
            minValue: 0,
            maxValue: 9999999.9,
            defaultValue: 0,
          },
          {
            name: 'actualHours',
            kind: 'number',
            label: 'Actual hours',
            required: true,
            suffix: 'hours',
            minValue: 0,
            maxValue: 9999999.9,
            disabled: true,
            defaultValue: 0,
          },
        ],
      },
    ],
    tabs: [
      { label: 'Overview', icon: 'information-circle', sectionIndexes: [0] },
      { label: 'Plan', icon: 'clipboard-document-list', sectionIndexes: [1] },
      { label: 'Budget', icon: 'currency-dollar', sectionIndexes: [2] },
    ],
  },
  infolist: {
    // Overview + Budget only — no Plan tab on view (projects.md §3.2).
    sections: [
      {
        columns: 2,
        entries: [
          { name: 'name', label: 'Name' },
          { name: 'slug', label: 'Slug', copyable: true },
          {
            name: 'departmentId',
            label: 'Department',
            placeholder: 'No department',
            getState: (record, ctx) => ctx.rel('departments', record.departmentId, 'name') || null,
          },
          {
            name: 'status',
            label: 'Status',
            kind: 'badge',
            format: (value) => enumLabel(PROJECT_STATUS, value),
            color: enumColor(PROJECT_STATUS),
            icon: enumIcon(PROJECT_STATUS),
          },
          {
            name: 'priority',
            label: 'Priority',
            kind: 'badge',
            format: (value) => enumLabel(TASK_PRIORITY, value),
            color: enumColor(TASK_PRIORITY),
            icon: enumIcon(TASK_PRIORITY),
          },
          { name: 'color', label: 'Color', kind: 'color', placeholder: 'No color' },
          { name: 'startDate', label: 'Start date', date: true },
          { name: 'endDate', label: 'End date', date: true, placeholder: 'No end date' },
          {
            name: 'description',
            label: 'Description',
            span: 'full',
            placeholder: 'No description',
          },
        ],
      },
      {
        columns: 2,
        entries: [
          { name: 'budget', label: 'Budget', money: 'usd', placeholder: '$0.00' },
          { name: 'spent', label: 'Spent', money: 'usd', placeholder: '$0.00' },
          {
            name: 'estimatedHours',
            label: 'Estimated hours',
            placeholder: '0',
            format: (value) => (value == null ? null : `${num(value)} hours`),
          },
          {
            name: 'actualHours',
            label: 'Actual hours',
            placeholder: '0',
            format: (value) => (value == null ? null : `${num(value)} hours`),
          },
        ],
      },
    ],
    tabs: [
      { label: 'Overview', icon: 'information-circle', sectionIndexes: [0] },
      { label: 'Budget', icon: 'currency-dollar', sectionIndexes: [1] },
    ],
  },
  columns: (ctx) => [
    { name: 'name', label: 'Name', sortable: true, searchable: true },
    badgeColumn('status', 'Status', PROJECT_STATUS),
    badgeColumn('priority', 'Priority', TASK_PRIORITY),
    {
      name: 'departmentId',
      label: 'Department',
      sortable: true,
      toggleable: true,
      placeholder: 'No department',
      getState: (record) => ctx.rel('departments', record.departmentId, 'name') || null,
    },
    {
      name: 'budget',
      label: 'Budget',
      money: 'USD',
      alignment: 'end',
      sortable: true,
      summaries: [{ kind: 'sum', money: 'USD' }],
    },
    {
      name: 'spent',
      label: 'Spent',
      money: 'USD',
      alignment: 'end',
      sortable: true,
      summaries: [{ kind: 'sum', money: 'USD' }],
    },
    {
      name: 'progress',
      label: 'Progress',
      alignment: 'end',
      getState: (record) => projectProgressPercent(record),
      formatState: renderProgress,
    },
    { name: 'startDate', label: 'Start date', date: true, sortable: true, toggleable: true },
    { name: 'endDate', label: 'End date', date: true, sortable: true, toggleable: true },
  ],
  filters: (ctx) => [
    { name: 'status', kind: 'select', label: 'Status', options: enumOptions(PROJECT_STATUS) },
    { name: 'priority', kind: 'select', label: 'Priority', options: enumOptions(TASK_PRIORITY) },
    {
      name: 'department',
      kind: 'select',
      label: 'Department',
      attribute: 'departmentId',
      options: relationFilterOptions(ctx, 'departments'),
    },
    { name: 'trashed', kind: 'trashed', label: 'Trashed' },
  ],
  defaultSort: { column: 'startDate', direction: 'desc' },
  // ProjectStats (projects.md §6), bound to the filtered query.

  headerStats: ProjectStatsWidget,
  headerStatsQuery: ProjectStatsQuery,

  recordActions: [
    {
      name: 'view',
      label: 'View',
      icon: 'eye',
      href: (record) => `/admin/projects/${record?.id}`,
    },
    editAction('projects'),
    ...projectWorkflowActions(),
    blockedDeleteAction(),
  ],
  recordActionsGrouped: true,
  bulkActions: [blockedDeleteAction()],
  tableDeleteBlocked: true,
  viewHeaderActions: [...projectWorkflowActions(), editAction('projects')],
  createDefaults: () => ({
    status: 'planning',
    priority: 'medium',
    budget: 0,
    spent: 0,
    estimatedHours: 0,
    actualHours: 0,
    plan: [],
    departmentId: null,
    color: null,
    endDate: null,
    description: null,
  }),
  beforeSave: (_ctx, data, _operation, record) => ({
    ...data,
    plan: Array.isArray(data.plan) ? data.plan : (record?.plan ?? []),
    spent: data.spent ?? record?.spent ?? 0,
    actualHours: data.actualHours ?? record?.actualHours ?? 0,
  }),

  relationManagers: [projectTasksRelationManager, projectTimesheetsRelationManager],

};
