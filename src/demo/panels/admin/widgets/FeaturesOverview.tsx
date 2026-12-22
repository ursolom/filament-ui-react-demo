/** FeaturesOverview widget (DEMO-WIDGET-014) for the Welcome dashboard. */

import {
  Badge,
  Icon,
} from 'filament-ui-react/components/primitives';
import { type IconName } from 'filament-ui-react/components/primitives';
import { type DemoCtx } from '../../../types';

interface FeatureRow {
  name: string;
  resource: string;
  description: string;
  href: (ctx: DemoCtx) => string | null;
}
interface FeatureCategory {
  name: string;
  icon: IconName;
  color: string;
  features: FeatureRow[];
}

const firstId = (ctx: DemoCtx, collection: Parameters<DemoCtx['all']>[0]) =>
  ctx.all(collection)[0]?.id ?? null;

/**
 * FeaturesOverview (DEMO-WIDGET-014): transcribed row-for-row from the
 * official filamentphp/demo FeaturesOverview widget — 7 categories,
 * 13/11/5/13/3/6/10 = 61 features, exact names/descriptions/resources.
 * Record-dependent rows deep-link to the first local record and are
 * omitted when none exists (same array_filter behaviour as upstream).
 */
const FEATURE_CATEGORIES: FeatureCategory[] = [
  {
    name: "Tables & Columns",
    icon: 'o-table-cells',
    color: 'blue',
    features: [
      { name: "Searchable & sortable", resource: "Products", description: "Full-text search with sortable column headers", href: () => '/admin/shop/products' },
      { name: "Responsive mobile tables", resource: "Customers", description: "Text-heavy tables without special column alignment stack into readable record cards on small screens", href: () => '/admin/shop/customers' },
      { name: "Image columns", resource: "Products", description: "Thumbnails from Spatie Media Library", href: () => '/admin/shop/products' },
      { name: "USD money formatting", resource: "Orders", description: "Order amounts use consistent USD formatting without a redundant currency field", href: () => '/admin/shop/orders' },
      { name: "Column summarizers", resource: "Orders", description: "Scroll to the table footer to see summed order totals and shipping costs", href: () => '/admin/shop/orders' },
      { name: "Inline editing", resource: "Leave Requests", description: "Click a status cell to change it inline", href: () => '/admin/hr/leave-requests' },
      { name: "Table grouping", resource: "Orders", description: "Toggle grouping using the group icon in table header", href: () => '/admin/shop/orders' },
      { name: "Toggleable columns", resource: "Employees", description: "Click the column toggle icon in the table header", href: () => '/admin/hr/employees' },
      { name: "Color columns", resource: "Employees", description: "Hidden by default \u2014 enable \"Team color\" via the column toggle icon to see swatches", href: () => '/admin/hr/employees' },
      { name: "Column layouts", resource: "Authors", description: "Custom multi-row layouts with split and stack", href: () => '/admin/blog/authors' },
      { name: "Drag-and-drop reordering", resource: "Brands", description: "Click the reorder toggle in the table header, then drag rows", href: () => '/admin/shop/brands' },
      { name: "Truncated text tooltips", resource: "Tasks", description: "Hover over a shortened task title to reveal the complete value", href: () => '/admin/tasks' },
      { name: "Copyable columns", resource: "Orders", description: "Click identifiers such as order numbers, SKUs, references, and emails to copy them", href: () => '/admin/shop/orders' },
    ],
  },
  {
    name: "Forms",
    icon: 'o-pencil-square',
    color: 'emerald',
    features: [
      { name: "Wizard", resource: "Orders", description: "The create form uses a step wizard at the top", href: () => '/admin/shop/orders/create' },
      { name: "Repeater", resource: "Orders", description: "See the order items table with existing line items", href: (ctx) => { const id = firstId(ctx, 'orders'); return id ? `/admin/shop/orders/${id}/edit` : null; } },
      { name: "Builder blocks", resource: "Projects", description: "See the \"Plan\" tab for existing milestone and task group blocks", href: (ctx) => { const id = firstId(ctx, 'projects'); return id ? `/admin/projects/${id}/edit` : null; } },
      { name: "Rich editor", resource: "Posts", description: "WYSIWYG content editing with existing content", href: (ctx) => { const id = firstId(ctx, 'posts'); return id ? `/admin/blog/posts/${id}/edit` : null; } },
      { name: "Media uploads", resource: "Products", description: "Multiple images with reordering", href: (ctx) => { const id = firstId(ctx, 'products'); return id ? `/admin/shop/products/${id}/edit` : null; } },
      { name: "Color picker", resource: "Departments", description: "Open the create/edit modal to see the color field", href: () => '/admin/hr/departments' },
      { name: "Inline create", resource: "Orders", description: "Click the \"+\" icon in the Customer select to create a new customer inline", href: () => '/admin/shop/orders/create' },
      { name: "Conditional fields", resource: "Employees", description: "Change \"Employment type\" to see salary vs hourly rate toggle", href: (ctx) => { const id = firstId(ctx, 'employees'); return id ? `/admin/hr/employees/${id}/edit` : null; } },
      { name: "Tags input", resource: "Posts", description: "See existing tags on the post form", href: (ctx) => { const id = firstId(ctx, 'posts'); return id ? `/admin/blog/posts/${id}/edit` : null; } },
      { name: "Reactive fields", resource: "Expenses", description: "Edit line items and watch the total auto-calculate as you type", href: (ctx) => { const id = firstId(ctx, 'expenses'); return id ? `/admin/hr/expenses/${id}/edit` : null; } },
      { name: "Form tabs", resource: "Employees", description: "See Personal, Employment & Documents tabs with existing data", href: (ctx) => { const id = firstId(ctx, 'employees'); return id ? `/admin/hr/employees/${id}/edit` : null; } },
    ],
  },
  {
    name: "Filters",
    icon: 'o-funnel',
    color: 'purple',
    features: [
      { name: "Query builder", resource: "Products", description: "Click the filter icon above the table", href: () => '/admin/shop/products' },
      { name: "Select filters", resource: "Employees", description: "Open the filter panel to see select-based filters for type, department & more", href: () => '/admin/hr/employees' },
      { name: "Ternary filter", resource: "Employees", description: "Open the filter panel to find the three-state \"Is active\" toggle", href: () => '/admin/hr/employees' },
      { name: "Trashed filter", resource: "Orders", description: "Open the filter panel to toggle soft-deleted record visibility", href: () => '/admin/shop/orders' },
      { name: "Filters above content", resource: "Products", description: "Click the collapsed filter bar above the table to expand it", href: () => '/admin/shop/products' },
    ],
  },
  {
    name: "Table Actions",
    icon: 'o-bolt',
    color: 'amber',
    features: [
      { name: "Action groups", resource: "Products", description: "Dropdown menu grouping multiple actions \u2014 click the \"...\" button on any row", href: () => '/admin/shop/products' },
      { name: "Slide-over modals", resource: "Orders", description: "Click \"Ship\" on a processing order to see a full-height slide-over panel", href: () => '/admin/shop/orders' },
      { name: "Modal forms", resource: "Customers", description: "Click \"Send email\" on any row to open a form modal", href: () => '/admin/shop/customers' },
      { name: "Modal icon & color", resource: "Products", description: "Click \"...\" then \"Adjust price\" on any row to see the custom modal icon and color", href: () => '/admin/shop/products' },
      { name: "Custom confirmation", resource: "Projects", description: "Click \"Put on hold\" on an active project row", href: () => '/admin/projects' },
      { name: "URL actions", resource: "Brands", description: "Click the globe icon to visit the brand's website", href: () => '/admin/shop/brands' },
      { name: "Tooltips", resource: "Brands", description: "Hover over the row action icons to see tooltips", href: () => '/admin/shop/brands' },
      { name: "Dynamic state", resource: "Employees", description: "Click \"...\" on any row \u2014 the toggle action shows different icon, label & color per record", href: () => '/admin/hr/employees' },
      { name: "Lifecycle hooks", resource: "Expenses", description: "Click \"Submit\" on a draft expense row \u2014 validates total > 0 before running", href: () => '/admin/hr/expenses' },
      { name: "Infolist modals", resource: "Employees", description: "Click \"View profile\" in the row dropdown for a read-only slide-over", href: () => '/admin/hr/employees' },
      { name: "Bulk actions", resource: "Products", description: "Select rows with checkboxes, then use the bulk action dropdown", href: () => '/admin/shop/products' },
      { name: "Conditional logic", resource: "Orders", description: "Click \"...\" on different order rows \u2014 each status shows different actions", href: () => '/admin/shop/orders' },
      { name: "Extra modal footer actions", resource: "Orders", description: "Additional buttons in modal footer \u2014 click \"Ship\" then see \"Ship & notify\"", href: () => '/admin/shop/orders' },
    ],
  },
  {
    name: "Infolists",
    icon: 'o-eye',
    color: 'cyan',
    features: [
      { name: "Rich text entries", resource: "Posts", description: "Formatted text, icons, badges & prose", href: (ctx) => { const id = firstId(ctx, 'posts'); return id ? `/admin/blog/posts/${id}` : null; } },
      { name: "Media entries", resource: "Posts", description: "Display Spatie Media Library images", href: (ctx) => { const id = firstId(ctx, 'posts'); return id ? `/admin/blog/posts/${id}` : null; } },
      { name: "Repeatable entries", resource: "Expenses", description: "Table-style related record display", href: (ctx) => { const id = firstId(ctx, 'expenses'); return id ? `/admin/hr/expenses/${id}` : null; } },
    ],
  },
  {
    name: "Page & Header Actions",
    icon: 'o-rectangle-stack',
    color: 'pink',
    features: [
      { name: "Replicate action", resource: "Orders", description: "Click \"Replicate\" in the edit page header", href: (ctx) => { const id = firstId(ctx, 'orders'); return id ? `/admin/shop/orders/${id}/edit` : null; } },
      { name: "Keyboard shortcuts", resource: "Posts", description: "Press Cmd+Shift+P on the view page to quick-publish (only on unpublished posts)", href: (ctx) => { const id = firstId(ctx, 'posts'); return id ? `/admin/blog/posts/${id}` : null; } },
      { name: "Export action", resource: "Authors", description: "Click \"Export\" in the page header", href: () => '/admin/blog/authors' },
      { name: "Import action", resource: "Blog Categories", description: "Click \"Import\" in the page header", href: () => '/admin/blog/categories' },
      { name: "Badge on action", resource: "Employees", description: "Dynamic count badge on action buttons \u2014 see \"Leave requests\" in the page header", href: () => '/admin/hr/employees' },
      { name: "Status workflow", resource: "Expenses", description: "Actions shown depend on expense status \u2014 try a submitted expense's view page", href: (ctx) => { const id = firstId(ctx, 'expenses'); return id ? `/admin/hr/expenses/${id}` : null; } },
    ],
  },
  {
    name: "Navigation & Pages",
    icon: 'o-squares-2-x-2',
    color: 'gray',
    features: [
      { name: "Navigation badges", resource: "Orders", description: "Live record counts on sidebar items", href: () => '/admin/shop/orders' },
      { name: "Sub-navigation", resource: "Posts", description: "See the tabs at the top switching between View, Edit, and Comments", href: (ctx) => { const id = firstId(ctx, 'posts'); return id ? `/admin/blog/posts/${id}` : null; } },
      { name: "Page tabs", resource: "Employees", description: "Filter table content with tab toggles", href: () => '/admin/hr/employees' },
      { name: "Deferred tab badges", resource: "Orders", description: "Status counts load after the page so tabs stay informative without delaying the table", href: () => '/admin/shop/orders' },
      { name: "Dashboard widgets", resource: "Shop", description: "See the stats, line charts, and order table on this page", href: () => '/admin/shop' },
      { name: "Manage records", resource: "Authors", description: "Create, edit, and delete authors without leaving the list page", href: () => '/admin/blog/authors' },
      { name: "Relation managers", resource: "Products", description: "Scroll below the form to see the Comments relation manager", href: (ctx) => { const id = firstId(ctx, 'products'); return id ? `/admin/shop/products/${id}/edit` : null; } },
      { name: "Soft deletes", resource: "Orders", description: "See Restore & Force Delete in the edit page header, and TrashedFilter in filters", href: () => '/admin/shop/orders' },
      { name: "Global search", resource: "Try it!", description: "Focus the sidebar search with Cmd+K or Ctrl+K", href: () => '/admin' },
      { name: "Manage related records", resource: "Posts", description: "Dedicated page for child records \u2014 see the Comments tab in sub-navigation", href: (ctx) => { const id = firstId(ctx, 'posts'); return id ? `/admin/blog/posts/${id}/comments` : null; } },
    ],
  },
];

export function FeaturesOverview({ ctx }: { ctx: DemoCtx }) {
  const categories = FEATURE_CATEGORIES.map((category) => ({
    ...category,
    rows: category.features
      .map((feature) => ({ ...feature, target: feature.href(ctx) }))
      .filter((row) => row.target !== null),
  })).filter((category) => category.rows.length > 0);
  const total = categories.reduce((sum, c) => sum + c.rows.length, 0);
  // Official blade: mt-6 space-y-6, category cards sit directly in the
  // masonry (no outer section/inset card). Exact row metrics are inline
  // because styles/demo.css does not carry these metrics: 68px row pitch,
  // 14.5px/500 feature title, 13.5px description, pale 5px dot.
  return (
    <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div className="fi-demo-features-header" style={{ marginBottom: 0 }}>
        <span
          className="fi-demo-features-tile"
          aria-hidden="true"
          style={{ width: 48, height: 48 }}
        >
          <Icon name="o-sparkles" size="lg" />
        </span>
        <div className="fi-demo-features-heading">
          <h2 style={{ fontWeight: 500 }}>Features Overview</h2>
          <p>Click any feature to see it in action across the demo</p>
        </div>
        <Badge color="primary">
          <span
            className="fi-demo-features-dot"
            aria-hidden="true"
            style={{ width: 6, height: 6 }}
          />
          {total} features
        </Badge>
      </div>
      <div className="fi-demo-features-masonry">
        {categories.map((category) => (
          <div
            key={category.name}
            className="fi-demo-features-card"
            style={{ background: 'var(--role-surface-bg, transparent)' }}
          >
            <div
              className="fi-demo-features-accent"
              data-color={category.color}
              aria-hidden="true"
              style={{ height: 4 }}
            />
            <div
              className="fi-demo-features-card-header"
              style={{ padding: '16px 20px 12px' }}
            >
              <span
                className="fi-demo-features-card-tile"
                data-color={category.color}
                style={{ width: 40, height: 40, borderRadius: 8 }}
              >
                <Icon name={category.icon} size="md" />
              </span>
              <div>
                <div
                  className="fi-demo-features-card-title"
                  style={{ fontSize: 14, lineHeight: '20px' }}
                >
                  {category.name}
                </div>
                <div
                  className="fi-demo-features-card-count"
                  style={{ fontSize: 12, lineHeight: '16px' }}
                >
                  {category.rows.length} feature{category.rows.length === 1 ? '' : 's'}
                </div>
              </div>
            </div>
            <div
              aria-hidden="true"
              style={{
                marginInline: 20,
                borderTop: '1px solid var(--role-border, transparent)',
              }}
            />
            <ul className="fi-demo-features-list" style={{ padding: 8 }}>
              {category.rows.map((row) => (
                <li key={row.name}>
                  <button
                    type="button"
                    className="fi-demo-features-row"
                    style={{
                      minHeight: 68,
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 12px',
                      boxSizing: 'border-box',
                    }}
                    onClick={() => row.target && ctx.navigate(row.target)}
                  >
                    <span
                      className="fi-demo-features-row-dot"
                      data-color={category.color}
                      aria-hidden="true"
                      style={{
                        width: 5,
                        height: 5,
                        marginTop: 0,
                        opacity: 0.4,
                      }}
                    />
                    <span className="fi-demo-features-row-main" style={{ gap: 2 }}>
                      <span
                        className="fi-demo-features-row-name"
                        style={{
                          fontSize: 14.5,
                          lineHeight: '20px',
                          fontWeight: 500,
                          flexWrap: 'nowrap',
                        }}
                      >
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {row.name}
                        </span>
                        <span
                          className="fi-demo-features-chip"
                          style={{
                            flexShrink: 0,
                            borderRadius: 6,
                            padding: '2px 6px',
                            fontSize: 10,
                            fontWeight: 500,
                            lineHeight: 1.25,
                          }}
                        >
                          {row.resource}
                        </span>
                      </span>
                      <span
                        className="fi-demo-features-row-desc"
                        style={{ fontSize: 13.5, lineHeight: '18px' }}
                      >
                        {row.description}
                      </span>
                    </span>
                    <Icon name="o-chevron-right" size="sm" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
