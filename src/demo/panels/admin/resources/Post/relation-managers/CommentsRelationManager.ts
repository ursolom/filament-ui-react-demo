/** Comments manage-related manager for Posts (not a relation manager). */

import { type RelationManagerDef } from '../../../../../types';
import { type Post } from 'filament-ui-react/state';

/**
 * Comments manage-related page (DEMO-RESOURCE-006 §2/§3.3/§4.2): a
 * ManageRelatedRecords page, not a relation manager. Creating a comment
 * here sends NO database notification (unlike product comments).
 */
export const postCommentsRelationManager: RelationManagerDef = {
  relationship: 'comments',
  title: 'Comments',
  icon: 'o-chat-bubble-left-ellipsis',
  collection: 'comments',
  rows: (ctx, parent) =>
    ctx
      .all('comments')
      .filter((c) => c.commentableType === 'Post' && c.commentableId === parent.id),
  columns: (ctx) => [
    { name: 'title', label: 'Title', searchable: true, sortable: true },
    {
      name: 'customer.name',
      label: 'Customer',
      searchable: true,
      sortable: true,
      getState: (record) => ctx.rel('customers', record.customerId, 'name'),
    },
    {
      name: 'isVisible',
      kind: 'icon',
      boolean: true,
      label: 'Public visibility',
      sortable: true,
    },
  ],
  form: {
    sections: [
      {
        columns: 1,
        fields: [
          { name: 'title', kind: 'text', label: 'Title', required: true },
          {
            name: 'customerId',
            kind: 'select',
            label: 'Customer',
            required: true,
            searchable: true,
            relation: { collection: 'customers', labelField: 'name' },
          },
          {
            name: 'isVisible',
            kind: 'toggle',
            label: 'Public visibility',
            defaultValue: true,
          },
          { name: 'content', kind: 'rich', label: 'Content', required: true },
        ],
      },
    ],
  },
  infolist: {
    sections: [
      {
        columns: 1,
        entries: [
          { name: 'title', label: 'Title', placeholder: 'Untitled' },
          {
            name: 'customerId',
            label: 'Customer',
            placeholder: 'No customer',
            getState: (record, ctx) => ctx.rel('customers', record.customerId, 'name') || null,
          },
          { name: 'isVisible', kind: 'icon', label: 'Public visibility' },
          { name: 'content', label: 'Content', placeholder: 'No content' },
        ],
      },
    ],
  },
  createDefaults: (_ctx, parent) => ({
    commentableType: 'Post',
    commentableId: parent.id,
    isVisible: true,
  }),
  // Row/bulk delete blocked with the documented warning toast (§4.2).
  canDelete: false,
  defaultSort: { column: 'createdAt', direction: 'desc' },
};
