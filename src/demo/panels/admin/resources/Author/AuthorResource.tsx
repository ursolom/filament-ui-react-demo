/** DEMO-RESOURCE-008 — Blog / Authors resource descriptor. */

import { blankToNull } from '../shared/blog';
import { type ResourceDef } from '../../../../types';
import { type ColumnDef } from 'filament-ui-react/components/tables';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-008 — Blog / Authors                                  */
/* ------------------------------------------------------------------ */

export const AuthorResource: ResourceDef = {
  id: 'DEMO-RESOURCE-008',
  slug: 'blog/authors',
  collection: 'authors',
  label: 'Authors',
  modelLabel: 'Author',
  recordTitleField: 'name',
  archetype: 'manage',
  // No infolist and no View action anywhere (§1/§2).

  // §3 flat modal form; modal schema columns 2 (INFERRED), bio full.
  form: {
    sections: [
      {
        columns: 2,
        fields: [
          { name: 'name', kind: 'text', label: 'Name', required: true, maxLength: 255 },
          {
            name: 'email',
            kind: 'email',
            label: 'Email address',
            required: true,
            maxLength: 255,
            email: true,
            unique: true,
          },
          { name: 'bio', kind: 'rich', label: 'Bio', span: 'full' },
          {
            name: 'githubHandle',
            label: 'GitHub handle',
            kind: 'text',
            maxLength: 255,
            prefix: 'github.com/',
          },
          {
            name: 'twitterHandle',
            label: 'Twitter handle',
            kind: 'text',
            maxLength: 255,
            prefix: '@',
          },
        ],
      },
    ],
  },

  // §4 layout columns: one Split (from md) of two Stacks.
  // TODO-VERIFY: `icon-github` / `icon-twitter` are custom icon-font
  // names in the original; brand-icon registration is unverified.
  columns: () => [
    {
      name: 'layout',
      kind: 'layout-split',
      columns: [
        {
          name: 'identity',
          kind: 'layout-stack',
          columns: [
            { name: 'name', label: 'Name', weight: 'medium', sortable: true, searchable: true },
            {
              name: 'email',
              label: 'Email address',
              color: 'gray',
              sortable: true,
              searchable: true,
            },
          ],
        },
        {
          name: 'socials',
          kind: 'layout-stack',
          columns: [
            { name: 'githubHandle', label: 'GitHub handle', icon: 'icon-github' },
            { name: 'twitterHandle', label: 'Twitter handle', icon: 'icon-twitter' },
          ],
        },
      ],
    },
  ],
  defaultSort: { column: 'name', direction: 'asc' },

  // §4 record ActionGroup: conditional external links, then engine
  // Edit modal and the blocked Delete. No real-delete path exists.
  recordActionsGrouped: true,
  recordActions: [
    {
      name: 'view_github',
      label: 'View GitHub',
      icon: 'icon-github',
      color: 'gray',
      hidden: (record) => !record?.githubHandle,
      href: (record) => `https://github.com/${String(record?.githubHandle ?? '')}`,
      openInNewTab: true,
    },
    {
      name: 'view_twitter',
      label: 'View Twitter',
      icon: 'icon-twitter',
      color: 'gray',
      hidden: (record) => !record?.twitterHandle,
      // Label says Twitter, URL is x.com (§7 quirk, preserved).
      href: (record) => `https://x.com/${String(record?.twitterHandle ?? '')}`,
      openInNewTab: true,
    },
  ],
  bulkActions: 'default',
  tableDeleteBlocked: true,

  createDefaults: () => ({
    photo: null,
    bio: null,
    githubHandle: null,
    twitterHandle: null,
  }),
  beforeSave: (_ctx, data) => ({
    ...data,
    bio: blankToNull(data.bio),
    githubHandle: blankToNull(
      String(data.githubHandle ?? '').replace(/^https?:\/\/(www\.)?github\.com\//, '').replace(/^@/, ''),
    ),
    twitterHandle: blankToNull(
      String(data.twitterHandle ?? '').replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//, '').replace(/^@/, ''),
    ),
  }),

  // §7 AuthorExporter columns. TODO-VERIFY: descriptor column names
  // are camelCase state fields; the exporter's documented names are
  // id/name/email/github_handle/twitter_handle/created_at/updated_at.
  exportColumns: [
    'id',
    'name',
    'email',
    'githubHandle',
    'twitterHandle',
    'createdAt',
    'updatedAt',
  ],
};
