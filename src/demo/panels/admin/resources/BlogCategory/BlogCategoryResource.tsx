/** DEMO-RESOURCE-007 — Blog / Categories resource descriptor. */

import {
  slugify,
  deriveSlug,
  blankToNull,
} from '../shared/blog';
import { type ResourceDef } from '../../../../types';
import { type ColumnDef } from 'filament-ui-react/components/tables';
import { type Post } from 'filament-ui-react/state';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-007 — Blog / Categories                               */
/* ------------------------------------------------------------------ */

export const BlogCategoryResource: ResourceDef = {
  id: 'DEMO-RESOURCE-007',
  slug: 'blog/categories',
  collection: 'postCategories',
  // TODO-VERIFY: generated navigation label ("Categories" vs
  // "Post Categories") is UNVERIFIED in the spec (§1).
  label: 'Categories',
  modelLabel: 'Category',
  recordTitleField: 'name',
  archetype: 'manage',
  rowClickAction: 'view',

  // §3.1 flat modal form; modal schema columns 2 (INFERRED), with the
  // rich description spanning full width.
  form: {
    sections: [
      {
        columns: 2,
        fields: [
          {
            name: 'name',
            kind: 'text',
            label: 'Name',
            required: true,
            maxLength: 255,
            onChangeDerive: deriveSlug,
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
            name: 'isVisible',
            kind: 'toggle',
            label: 'Visibility',
            defaultValue: true,
          },
        ],
      },
    ],
  },

  // §3.2 view-modal infolist, one column. TODO-VERIFY: inlineLabel()
  // (label and value on one line) has no descriptor equivalent.
  infolist: {
    sections: [
      {
        columns: 1,
        entries: [
          { name: 'name', label: 'Name' },
          { name: 'slug', label: 'Slug', copyable: true },
          { name: 'description', label: 'Description', placeholder: 'No description' },
          { name: 'isVisible', kind: 'icon', label: 'Visibility' },
          { name: 'updatedAt', label: 'Last modified at', dateTime: true },
        ],
      },
    ],
  },

  // §4 columns. TODO-VERIFY: name's medium weight has no ColumnDef
  // equivalent.
  columns: () => [
    { name: 'name', label: 'Name', sortable: true, searchable: true },
    {
      name: 'slug',
      label: 'Slug',
      copyable: true,
      sortable: true,
      searchable: true,
      toggleable: true,
    },
    // Visibility is deliberately not sortable.
    { name: 'isVisible', kind: 'icon', boolean: true, label: 'Visibility' },
    {
      name: 'updatedAt',
      label: 'Last modified at',
      date: true,
      toggleable: true,
      toggledHiddenByDefault: true,
    },
  ],
  defaultSort: { column: 'name', direction: 'asc' },

  // §4 record ActionGroup: toggle_visibility, then engine View/Edit
  // modals and the blocked Delete. There is no real-delete path.
  recordActionsGrouped: true,
  recordActions: [
    {
      name: 'toggle_visibility',
      label: (record) => (record?.isVisible ? 'Hide category' : 'Show category'),
      icon: (record) => (record?.isVisible ? 'eye-slash' : 'eye'),
      color: 'gray',
      run: (ctx, record) => {
        if (!record) return;
        ctx.store.update('postCategories', record.id, { isVisible: !record.isVisible });
      },
    },
  ],
  bulkActions: 'default',
  tableDeleteBlocked: true,

  createDefaults: () => ({
    description: null,
    isVisible: true,
    seoTitle: null,
    seoDescription: null,
  }),
  beforeSave: (_ctx, data, operation) => ({
    ...data,
    slug: operation === 'create' && !data.slug ? slugify(String(data.name ?? '')) : data.slug,
    description: blankToNull(data.description),
  }),

  // §7 Blog CategoryImporter columns (upserts by slug; seo_title /
  // seo_description exist only here, never in form/infolist).
  // TODO-VERIFY: descriptor column names are camelCase state fields;
  // the importer's documented names are name/slug/description/
  // is_visible/seo_title/seo_description with required mappings on
  // name, slug and is_visible.
  importColumns: ['name', 'slug', 'description', 'isVisible', 'seoTitle', 'seoDescription'],
};
