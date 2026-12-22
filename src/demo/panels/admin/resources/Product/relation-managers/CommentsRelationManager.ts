/** Comments relation manager for Products (morphMany Comment). */

import {
  str,
  medium,
} from '../../shared/shop';
import { type RelationManagerDef } from '../../../../../types';

export const commentsRelationManager: RelationManagerDef = {
  // CommentsRelationManager: morphMany Comment, under the edit form.
  relationship: 'comments',
  title: 'Comments',
  collection: 'comments',
  rows: (ctx, parent) =>
    ctx
      .all('comments')
      .filter(
        (comment) =>
          comment.commentableType === 'Product' &&
          comment.commentableId === parent.id,
      ),
  columns: (ctx) => [
    {
      name: 'title',
      label: 'Title',
      searchable: true,
      sortable: true,
      formatState: medium,
    },
    {
      name: 'customerId',
      label: 'Customer',
      searchable: true,
      sortable: true,
      getState: (record) => ctx.rel('customers', record.customerId, 'name'),
    },
    {
      name: 'isVisible',
      kind: 'icon',
      label: 'Public visibility',
      boolean: true,
      sortable: true,
    },
  ],
  defaultSort: { column: 'createdAt', direction: 'desc' },
  form: {
    columns: 1,
    sections: [
      {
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
    columns: 1,
    sections: [
      {
        entries: [
          { name: 'title', label: 'Title', placeholder: 'Untitled' },
          {
            name: 'customerId',
            label: 'Customer',
            placeholder: 'No customer',
            getState: (record, ctx) =>
              ctx.rel('customers', record.customerId, 'name') || undefined,
          },
          {
            name: 'isVisible',
            kind: 'icon',
            label: 'Public visibility',
          },
          {
            name: 'content',
            label: 'Content',
            placeholder: 'No content',
            // markdown() in source; no markdown entry kind in the
            // descriptor API, rendered as text.
          },
        ],
      },
    ],
  },
  createDefaults: (_ctx, parent) => ({
    commentableType: 'Product',
    commentableId: parent.id,
    title: null,
    content: null,
    isVisible: true,
  }),
  // Database notification (bell), not a toast, after create.
  afterCreate: (ctx, parent, record) => {
    ctx.notifyDb({
      title: 'New comment',
      icon: 'o-chat-bubble-bottom-center-text',
      body: `**${ctx.rel('customers', record.customerId, 'name')} commented on product (${str(parent.name)}).**`,
    });
  },
  canCreate: true,
  canEdit: true,
  canView: true,
  // Comment deletes are blocked with the warning toast.
  canDelete: false,
};
