/** Project workflow actions shared by the view header and the table. */

import {
  enumOptions,
  today,
} from '../../shared/projects';
import { type DemoActionDef } from '../../../../../types';
import {
  PROJECT_STATUS,
  type ProjectStatus,
} from 'filament-ui-react/state';

export const projectWorkflowActions = (): DemoActionDef[] => [
  {
    name: 'change_status',
    label: 'Change status',
    icon: 'arrow-path-rounded-square',
    color: 'gray',
    modalWidth: 'md',
    submitLabel: 'Save',
    // TODO-VERIFY: sticky modal footer (projects.md §2) has no descriptor flag.
    form: [
      {
        name: 'status',
        kind: 'toggle-buttons',
        label: 'Status',
        required: true,
        inline: true,
        options: enumOptions(PROJECT_STATUS),
      },
    ],
    fillForm: (record) => ({ status: record?.status }),
    run: (ctx, record, data) => {
      if (!record) return;
      // No notification on change_status (projects.md §2).
      ctx.store.update('projects', record.id, { status: data.status as ProjectStatus });
    },
  },
  {
    name: 'put_on_hold',
    label: 'Put on hold',
    icon: 'pause',
    color: 'warning',
    hidden: (record) => record?.status !== 'active',
    requiresConfirmation: true,
    modalHeading: 'Put Project On Hold',
    modalDescription: 'This will pause all work on this project.',
    modalIcon: 'exclamation-triangle',
    run: (ctx, record) => {
      if (!record) return;
      ctx.store.update('projects', record.id, { status: 'on_hold' });
      ctx.toast({ title: 'Project put on hold', status: 'warning' });
    },
  },
  {
    name: 'resume',
    label: 'Resume',
    icon: 'play',
    color: 'success',
    hidden: (record) => record?.status !== 'on_hold',
    run: (ctx, record) => {
      if (!record) return;
      ctx.store.update('projects', record.id, { status: 'active' });
      ctx.toast({ title: 'Project resumed', status: 'success' });
    },
  },
  {
    name: 'complete',
    label: 'Complete',
    icon: 'check-circle',
    color: 'success',
    hidden: (record) => record?.status !== 'active' && record?.status !== 'on_hold',
    requiresConfirmation: true,
    run: (ctx, record) => {
      if (!record) return;
      // Completing overwrites end_date with today (projects.md §2/§7).
      ctx.store.update('projects', record.id, { status: 'completed', endDate: today() });
      ctx.toast({ title: 'Project completed', status: 'success' });
    },
  },
];

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-014 — Tasks (table reused project-scoped, §5.1)       */
/* ------------------------------------------------------------------ */

/**
 * Full Tasks table columns; `projectScoped` removes the project column
 * (project-tasks.md §4, projects.md §5.1). Grouping (project/status/
 * priority/assignee) and overdue row highlighting have no descriptor
 * fields — TODO-VERIFY engine support; not invented here.
 */
