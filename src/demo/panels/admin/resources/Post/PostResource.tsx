/** DEMO-RESOURCE-006 — Blog / Posts resource descriptor. */

import { postCommentsRelationManager } from './relation-managers/CommentsRelationManager';
import {
  slugify,
  deriveSlug,
  isPublished,
  blankToNull,
} from '../shared/blog';
import {
  type DemoActionDef,
  type DemoCtx,
  type ResourceDef,
} from '../../../../types';
import { type ColumnDef } from 'filament-ui-react/components/tables';
import { type Post } from 'filament-ui-react/state';
import { postGlobalSearch } from '../meta';
import { resolveStoredFileUrl } from '../../../../lib/resumable-upload';

/* ------------------------------------------------------------------ */
/* DEMO-RESOURCE-006 — Blog / Posts                                    */
/* ------------------------------------------------------------------ */

export const PostResource: ResourceDef = {
  id: 'DEMO-RESOURCE-006',
  slug: 'blog/posts',
  collection: 'posts',
  label: 'Posts',
  modelLabel: 'Post',
  recordTitleField: 'title',
  archetype: 'full-view',
  recordSubNavigation: true,
  manageRelated: { slug: 'comments', label: 'Comments', manager: postCommentsRelationManager },

  // Main section + Image rail (live official layout; pinned spec
  // §3.1 describes stacked sections — see visual-audit note).
  form: {
    columns: 3,
    sections: [
      {
        span: 2,
        columns: 2,
        fields: [
          {
            name: 'title',
            kind: 'text',
            label: 'Title',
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
          { name: 'content', kind: 'rich', label: 'Content', required: true, span: 'full' },
          {
            name: 'authorId',
            kind: 'select',
            label: 'Author',
            required: true,
            searchable: true,
            relation: { collection: 'authors', labelField: 'name' },
          },
          {
            name: 'postCategoryId',
            kind: 'select',
            label: 'Post category',
            required: true,
            searchable: true,
            relation: { collection: 'postCategories', labelField: 'name' },
          },
          // No default: empty/future date means Draft.
          { name: 'publishedAt', kind: 'date', label: 'Publishing date' },
          // SpatieTagsInput, free-form. TODO-VERIFY: tag suggestions are
          // UNVERIFIED in source (none configured per spec §9).
          { name: 'tags', kind: 'tags', label: 'Tags' },
        ],
      },
      {
        heading: 'Image',
        span: 1,
        collapsible: true,
        fields: [
          {
            name: 'image',
            kind: 'file',
            hiddenLabel: true,
            // Media collection `post-images`: single file.
            accept: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'],
            maxFiles: 1,
          },
        ],
      },
    ],
  },

  // §3.2: meta grid + image, then collapsible prose "Content" section.
  // TODO-VERIFY: the Flex/Grid arrangement and markdown/prose rendering
  // of `content` have no descriptor equivalent; sections/columns only.
  infolist: {
    sections: [
      {
        columns: 2,
        entries: [
          { name: 'title', label: 'Title' },
          { name: 'slug', label: 'Slug', copyable: true },
          {
            name: 'publishedAt',
            kind: 'badge',
            label: 'Publishing date',
            date: true,
            placeholder: 'Not published',
            color: (value) => (value ? 'success' : undefined),
          },
          {
            name: 'authorId',
            label: 'Author',
            placeholder: 'No author',
            getState: (record, ctx) => ctx.rel('authors', record.authorId, 'name') || null,
          },
          {
            name: 'postCategoryId',
            label: 'Category',
            placeholder: 'Uncategorized',
            getState: (record, ctx) =>
              ctx.rel('postCategories', record.postCategoryId, 'name') || null,
          },
          {
            name: 'tags',
            label: 'Tags',
            getState: (record) => (Array.isArray(record.tags) ? record.tags : []),
            format: (value) => (Array.isArray(value) ? value.join(', ') : ''),
          },
          // Hidden label in source; empty label is the closest descriptor.
          // Uploaded images are storage keys: resolve to the
          // auth-scoped preview route, seeded URLs pass through.
          {
            name: 'image',
            kind: 'image',
            label: '',
            // Same seeded fallback as the table column, so a post
            // without an uploaded image doesn't render an empty
            // placeholder box on the view page.
            getState: (record) =>
              resolveStoredFileUrl(record.image) ??
              `https://picsum.photos/seed/${record.id}/640/360`,
          },
        ],
      },
      {
        heading: 'Content',
        collapsible: true,
        entries: [{ name: 'content', label: '' }],
      },
    ],
  },

  // §4.1 columns. TODO-VERIFY: title's medium weight has no ColumnDef
  // equivalent; image alt text `View {title}` likewise.
  columns: (ctx) => [
    // Media collection `post-images`, `thumb` conversion (40x40).
    // Seeded images are deterministic picsum URLs; an uploaded
    // image is a storage key resolving to the auth-scoped preview
    // route. Legacy placeholder paths fall back to the seeded URL.
    {
      name: 'image',
      kind: 'image',
      label: 'Image',
      imageSize: 40,
      getState: (record) =>
        resolveStoredFileUrl(record.image) ??
        `https://picsum.photos/seed/${record.id}/80/80`,
    },
    { name: 'title', label: 'Title', sortable: true, searchable: true },
    {
      name: 'slug',
      label: 'Slug',
      copyable: true,
      sortable: true,
      searchable: true,
      toggleable: true,
      toggledHiddenByDefault: true,
    },
    {
      name: 'author.name',
      label: 'Author',
      sortable: true,
      searchable: true,
      toggleable: true,
      getState: (record) => ctx.rel('authors', record.authorId, 'name'),
    },
    {
      // Computed badge: Published (success) iff publishedAt is past,
      // otherwise Draft (default colour).
      name: 'status',
      label: 'Status',
      badge: true,
      getState: (record) => (isPublished(record) ? 'Published' : 'Draft'),
      color: (value) => (value === 'Published' ? 'success' : undefined),
    },
    {
      name: 'postCategory.name',
      label: 'Post category',
      sortable: true,
      searchable: true,
      toggleable: true,
      toggledHiddenByDefault: true,
      getState: (record) => ctx.rel('postCategories', record.postCategoryId, 'name'),
    },
    { name: 'publishedAt', label: 'Publishing date', date: true, sortable: true },
  ],

  // §4.1: one custom published_at date-range filter.
  filters: () => [
    {
      name: 'publishedAt',
      kind: 'filter',
      label: 'Publishing date',
      renderForm: ({ value, onChange }) => {
        const range = (value ?? {}) as { publishedFrom?: string; publishedUntil?: string };
        const lastYear = new Date().getFullYear() - 1;
        const today = new Date().toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        });
        return (
          <div>
            <label>
              Published from
              <input
                type="date"
                title={`Dec 18, ${lastYear}`}
                value={range.publishedFrom ?? ''}
                onChange={(event) =>
                  onChange({ ...range, publishedFrom: event.target.value || undefined })
                }
              />
            </label>
            <label>
              Published until
              <input
                type="date"
                title={today}
                value={range.publishedUntil ?? ''}
                onChange={(event) =>
                  onChange({ ...range, publishedUntil: event.target.value || undefined })
                }
              />
            </label>
          </div>
        );
      },
      apply: (record, value) => {
        const range = (value ?? {}) as { publishedFrom?: string; publishedUntil?: string };
        if (!range.publishedFrom && !range.publishedUntil) return true;
        if (!record.publishedAt) return false;
        const day = String(record.publishedAt).slice(0, 10);
        if (range.publishedFrom && day < range.publishedFrom) return false;
        if (range.publishedUntil && day > range.publishedUntil) return false;
        return true;
      },
      // TODO-VERIFY: indicator date formatting in the original is the
      // Filament date format; the raw ISO value is shown here.
      indicators: (value) => {
        const range = (value ?? {}) as { publishedFrom?: string; publishedUntil?: string };
        const labels: string[] = [];
        if (range.publishedFrom) labels.push(`Published from ${range.publishedFrom}`);
        if (range.publishedUntil) labels.push(`Published until ${range.publishedUntil}`);
        return labels;
      },
    },
  ],
  defaultSort: { column: 'publishedAt', direction: 'desc' },

  // §4.1 record ActionGroup: toggle_publish, then engine View/Edit and
  // the blocked Delete. Bulk is Delete only, also blocked.
  recordActionsGrouped: true,
  recordActions: [
    {
      name: 'toggle_publish',
      label: (record) => (isPublished(record) ? 'Unpublish' : 'Publish'),
      icon: (record) => (isPublished(record) ? 'x-circle' : 'rocket-launch'),
      color: (record) => (isPublished(record) ? 'warning' : 'success'),
      run: (ctx: DemoCtx, record) => {
        if (!record) return;
        const published = isPublished(record);
        ctx.store.update('posts', record.id, {
          publishedAt: published ? null : new Date().toISOString(),
        });
        // Table toggle toast is always success-styled (§4.1), unlike
        // the view page where unpublish warns.
        ctx.toast({ title: published ? 'Post unpublished' : 'Post published', status: 'success' });
      },
    },
  ],
  bulkActions: 'default',
  tableDeleteBlocked: true,

  // §2 view header: quick_publish OR unpublish, then Edit.
  viewHeaderActions: [
    {
      name: 'quick_publish',
      label: 'Quick publish',
      icon: 'rocket-launch',
      color: 'success',
      keyBinding: 'mod+shift+p',
      hidden: (record) => isPublished(record),
      run: (ctx, record) => {
        if (!record) return;
        ctx.store.update('posts', record.id, { publishedAt: new Date().toISOString() });
        ctx.toast({ title: 'Post published', status: 'success' });
      },
    },
    {
      name: 'unpublish',
      label: 'Unpublish',
      icon: 'x-circle',
      color: 'warning',
      hidden: (record) => !isPublished(record),
      run: (ctx, record) => {
        if (!record) return;
        ctx.store.update('posts', record.id, { publishedAt: null });
        ctx.toast({ title: 'Post unpublished', status: 'warning' });
      },
    },
    {
      name: 'edit',
      label: 'Edit',
      icon: 'pencil-square',
      href: (record) => (record ? `/admin/blog/posts/${record.id}/edit` : '/admin/blog/posts'),
    },
  ],

  // §2 edit header: View, Delete (real hard delete — engine default;
  // only table/comment deletes are blocked).
  editHeaderActions: [
    {
      name: 'view',
      label: 'View',
      icon: 'eye',
      href: (record) => (record ? `/admin/blog/posts/${record.id}` : '/admin/blog/posts'),
    },
  ],

  createDefaults: () => ({
    publishedAt: null,
    tags: [],
    image: null,
    seoTitle: null,
    seoDescription: null,
  }),
  beforeSave: (_ctx, data, operation) => ({
    ...data,
    slug:
      operation === 'create' && !data.slug ? slugify(String(data.title ?? '')) : data.slug,
    publishedAt: blankToNull(data.publishedAt),
    image: blankToNull(data.image),
    tags: Array.isArray(data.tags) ? data.tags : [],
  }),

  // §1 global search: title, slug, author.name, postCategory.name;
  // links to the view page.
  globalSearch: postGlobalSearch,
};

