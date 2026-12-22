/** DEMO-RESOURCE-014 — Tasks resource descriptor. */

import {
  taskBulkActions,
  taskWorkflowActions,
} from './actions/task-actions';
import {
  taskColumns,
  taskFilters,
  taskGroups,
  taskRecordClasses,
} from './tables/TasksTable';
import {
  enumOptions,
  blockedDeleteAction,
  editAction,
} from '../shared/projects';
import {
  type FieldDef,
  type ResourceDef,
} from '../../../../types';
import {
  TASK_PRIORITY,
  TASK_STATUS,
} from 'filament-ui-react/state';

export const TaskResource: ResourceDef = {
  id: 'DEMO-RESOURCE-014',
  slug: 'tasks',
  collection: 'tasks',
  label: 'Tasks',
  modelLabel: 'Task',
  recordTitleField: 'title',
  archetype: 'full',
  form: {
    sections: [
      {
        heading: 'Task Details',
        columns: 2,
        fields: [
          { name: 'title', kind: 'text', label: 'Title', required: true, maxLength: 255 },
          {
            name: 'projectId',
            kind: 'select',
            label: 'Project',
            required: true,
            searchable: true,
            relation: { collection: 'projects', labelField: 'name' },
          },
          {
            name: 'assignedTo',
            kind: 'select',
            label: 'Assigned to',
            searchable: true,
            relation: { collection: 'employees', labelField: 'name' },
          },
          {
            name: 'status',
            kind: 'toggle-buttons',
            label: 'Status',
            required: true,
            inline: true,
            span: 'full',
            defaultValue: 'backlog',
            options: enumOptions(TASK_STATUS),
          },
          {
            // Radio, not ToggleButtons (project-tasks.md §3).
            name: 'priority',
            kind: 'radio',
            label: 'Priority',
            required: true,
            inline: true,
            defaultValue: 'medium',
            options: enumOptions(TASK_PRIORITY),
          },
          {
            name: 'estimatedHours',
            kind: 'number',
            label: 'Estimated hours',
            step: 0.5,
            minValue: 0,
            maxValue: 99999.9,
            suffix: 'hours',
          },
          { name: 'dueDate', kind: 'date', label: 'Due date' },
          { name: 'description', kind: 'rich', label: 'Description', span: 'full' },
          {
            name: 'labels',
            kind: 'checkbox-list',
            label: 'Labels',
            span: 'full',
            // columns(4) in source; FieldDef has no option-columns setting
            // — TODO-VERIFY engine support.
            options: [
              { value: 'bug', label: 'Bug' },
              { value: 'feature', label: 'Feature' },
              { value: 'enhancement', label: 'Enhancement' },
              { value: 'documentation', label: 'Documentation' },
              { value: 'design', label: 'Design' },
              { value: 'testing', label: 'Testing' },
              { value: 'refactor', label: 'Refactor' },
              { value: 'urgent', label: 'Urgent' },
            ],
          },
          {
            name: 'completedAt',
            kind: 'datetime',
            label: 'Completed at',
            visibleWhen: (data) => data.status === 'completed',
          },
        ],
      },
    ],
  },
  columns: (ctx) => taskColumns(ctx, false),
  filters: (ctx) => taskFilters(ctx, false),
  groups: (ctx) => taskGroups(ctx, false),
  recordClasses: (record) => taskRecordClasses(record),
  defaultSort: { column: 'createdAt', direction: 'desc' },
  recordActions: [editAction('tasks'), ...taskWorkflowActions(), blockedDeleteAction()],
  recordActionsGrouped: true,
  bulkActions: taskBulkActions(),
  tableDeleteBlocked: true,
  createDefaults: () => ({
    status: 'backlog',
    priority: 'medium',
    assignedTo: null,
    description: null,
    estimatedHours: 0,
    actualHours: 0,
    dueDate: null,
    completedAt: null,
    labels: [],
    sort: 0,
  }),
};
