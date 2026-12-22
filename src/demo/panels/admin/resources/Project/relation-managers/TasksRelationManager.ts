/** Tasks relation manager for Projects (hasMany, scoped Tasks table). */

import {
  taskBulkActions,
  taskWorkflowActions,
} from '../../Task/actions/task-actions';
import {
  taskColumns,
  taskFilters,
  taskGroups,
  taskRecordClasses,
} from '../../Task/tables/TasksTable';
import { enumOptions } from '../../shared/projects';
import { type RelationManagerDef } from '../../../../../types';
import {
  TASK_PRIORITY,
  TASK_STATUS,
} from 'filament-ui-react/state';

export const projectTasksRelationManager: RelationManagerDef = {
  // Tasks hasMany (projects.md §5.1): scoped Tasks table + narrower form.
  relationship: 'tasks',
  title: 'Tasks',
  collection: 'tasks',
  rows: (ctx, parent) => ctx.all('tasks').filter((t) => t.projectId === parent.id),
  columns: (ctx) => taskColumns(ctx, true),
  filters: (ctx) => taskFilters(ctx, true),
  // Scoped table: project group omitted, overdue tint retained (§4).
  groups: (ctx) => taskGroups(ctx, true),
  recordClasses: (record) => taskRecordClasses(record),
  form: {
    sections: [
      {
        columns: 2,
        fields: [
          { name: 'title', kind: 'text', label: 'Title', required: true, maxLength: 255 },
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
            defaultValue: 'backlog',
            options: enumOptions(TASK_STATUS),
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
        ],
      },
    ],
  },
  createDefaults: (_ctx, parent) => ({
    projectId: parent.id,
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
  canCreate: true,
  canEdit: true,
  // Row Delete stays blocked in the scoped manager (projects.md §5.1).
  canDelete: false,
  recordActions: taskWorkflowActions(),
  bulkActions: taskBulkActions(),
  defaultSort: { column: 'createdAt', direction: 'desc' },
};
