import {
  type FilamentColor,
  type IconName,
} from 'filament-ui-react/components/primitives';
import {
  type ColumnDef,
  type FilterDef,
  type GroupDef,
} from 'filament-ui-react/components/tables';
import { type StatDef } from 'filament-ui-react/components/widgets';
import { type CollectionName } from 'filament-ui-react/state';
import { type DemoActionDef } from './actions';
import {
  type DemoCtx,
  type DemoRecord,
} from './context';
import {
  type FieldOptionDef,
  type FormSchemaDef,
  type WizardStepDef,
} from './form';
import { type InfolistSchemaDef } from './infolist';
import {
  type CollectionStats,
  type ServerFilters,
} from '../lib/data-api';

export interface RelationManagerDef {
  /** Relationship name, e.g. 'comments' (DEMO-RESOURCE-* §5). */
  relationship: string;
  title: string;
  icon?: IconName;
  /** Target collection. */
  collection: CollectionName;
  /** Rows for the parent record (engine supplies ctx). */
  rows: (ctx: DemoCtx, parent: DemoRecord) => DemoRecord[];
  columns: (ctx: DemoCtx, parent: DemoRecord) => ColumnDef<DemoRecord>[];
  filters?: (ctx: DemoCtx, parent: DemoRecord) => FilterDef<DemoRecord>[];
  form?: FormSchemaDef;
  infolist?: InfolistSchemaDef;
  /** Field defaults merged into created records (FK to parent etc.). */
  createDefaults?: (ctx: DemoCtx, parent: DemoRecord) => Record<string, unknown>;
  /** Custom create/update when the relation is not a plain FK create. */
  onCreate?: (ctx: DemoCtx, parent: DemoRecord, data: Record<string, unknown>) => void;
  onUpdate?: (ctx: DemoCtx, parent: DemoRecord, record: DemoRecord, data: Record<string, unknown>) => void;
  /** After-create hook (e.g. database notification on new comment). */
  afterCreate?: (ctx: DemoCtx, parent: DemoRecord, record: DemoRecord) => void;
  canCreate?: boolean;
  canEdit?: boolean;
  canView?: boolean;
  /** false = delete blocked with the documented warning toast. */
  canDelete?: boolean;
  /** Explicit associate/detach permission (defaults to whether
   *  the associate/detach handlers exist and not read-only). */
  canAssociate?: boolean;
  canDetach?: boolean;
  /** Associate/attach existing records (many-to-many / hasMany). */
  associate?: {
    label?: string;
    options: (ctx: DemoCtx, parent: DemoRecord) => FieldOptionDef[];
    run: (ctx: DemoCtx, parent: DemoRecord, targetId: string) => void;
  };
  /** Detach/dissociate instead of (or besides) delete. */
  detach?: {
    label?: string;
    run: (ctx: DemoCtx, parent: DemoRecord, record: DemoRecord) => void;
  };
  recordActions?: DemoActionDef[];
  headerActions?: DemoActionDef[];
  bulkActions?: DemoActionDef[];
  defaultSort?: { column: string; direction?: 'asc' | 'desc' };
  /** User-selectable table grouping (groups()); none applied by default
   *  unless defaultGroup is set. */
  groups?: (ctx: DemoCtx, parent: DemoRecord) => GroupDef<DemoRecord>[];
  defaultGroup?: string;
  /** stackedOnMobile(): rows stack into cards on small screens. */
  stackedOnMobile?: boolean;
  /** recordClasses(): extra row classes per record (danger tints). */
  recordClasses?: (
    record: DemoRecord,
    ctx: DemoCtx,
    parent: DemoRecord,
  ) => string | undefined;
  /** View-only manager (Departments → Employees). */
  readOnly?: boolean;
}

/* ------------------------------------------------------------------ */
/* Resource descriptor                                                 */
/* ------------------------------------------------------------------ */

export type ResourceArchetype = 'full' | 'full-view' | 'manage';

export interface ResourceTabDef {
  id: string;
  label: string;
  icon?: IconName;
  badge?: (ctx: DemoCtx) => string | number | undefined;
  /** Tab badge colour (Filament getTabBadgeColor). */
  badgeColor?: FilamentColor;
  /** Predicate over records; undefined = all. */
  filter?: (record: DemoRecord, ctx: DemoCtx) => boolean;
  /** Server equivalent of `filter` as exact-match fields, sent as
   *  filter[field]=value on the list request (tab = server filter). */
  serverFilter?: ServerFilters;
}

export interface ResourceDef {
  /** DEMO-RESOURCE-00X */
  id: string;
  slug: string; // e.g. 'shop/products' (no /admin prefix)
  collection: CollectionName;
  label: string; // plural, e.g. 'Products'
  modelLabel: string; // singular, e.g. 'Product'
  recordTitleField: string;
  archetype: ResourceArchetype;
  /**
   * Row-click destination override for manage resources: default
   * is the edit modal (Departments, Authors); Blog Categories
   * opens the view dialog instead, like the official table.
   */
  rowClickAction?: 'view' | 'edit';
  /** Wizard create steps (Orders, Expenses); edit uses `form`. */
  wizard?: WizardStepDef[];
  form: FormSchemaDef;
  infolist?: InfolistSchemaDef;
  columns: (ctx: DemoCtx) => ColumnDef<DemoRecord>[];
  filters?: (ctx: DemoCtx) => FilterDef<DemoRecord>[];
  filtersLayout?: 'dropdown' | 'modal' | 'above-content' | 'above-content-collapsible' | 'below-content';
  deferFilters?: boolean;
  defaultSort?: { column: string; direction?: 'asc' | 'desc' };
  tabs?: ResourceTabDef[];
  /** Header stats widget (DEMO-WIDGET-015..020) from the filtered query. */
  headerStats?: (records: DemoRecord[], ctx: DemoCtx) => StatDef[];
  /**
   * Server equivalent of headerStats: aggregates requested from
   * GET /api/collections/{collection}/stats under the current
   * search/filters/tab, mapped back to the same StatDefs. `extra`
   * entries are additional filtered stats calls for stats the
   * main aggregate cannot express (e.g. sum over one status);
   * their `filters` merge over the current filters, or a function
   * receives the current filters and returns the merge (null =
   * skip, the stat reads as zero). Falls back to headerStats over
   * the local store when the API is unavailable.
   */
  headerStatsQuery?: {
    agg: string[];
    groupBy?: string[];
    extra?: Array<{
      key: string;
      agg: string[];
      groupBy?: string[];
      filters?:
        | ServerFilters
        | ((current: ServerFilters) => ServerFilters | null);
    }>;
    fromStats: (
      stats: CollectionStats,
      extras: Record<string, CollectionStats | null>,
    ) => StatDef[];
  };
  /** Extra list-page header actions besides Create (import/export/custom). */
  listHeaderActions?: DemoActionDef[];
  /** Record (row) actions; engine adds Edit/View/Delete defaults when omitted. */
  recordActions?: DemoActionDef[] | 'default';
  /** Wrap record actions in an overflow ActionGroup (Products). */
  recordActionsGrouped?: boolean;
  bulkActions?: DemoActionDef[] | 'default';
  /** false = row/bulk delete blocked with warning toast (documented). */
  tableDeleteBlocked?: boolean;
  /** Header actions on create/edit/view pages (besides defaults). */
  editHeaderActions?: DemoActionDef[];
  viewHeaderActions?: DemoActionDef[];
  createHeaderActions?: DemoActionDef[];
  /** Defaults merged on create (status etc.). */
  createDefaults?: (ctx: DemoCtx) => Record<string, unknown>;
  /**
   * Extra edit-form data not on the record itself (relationship
   * repeater rows: order items, expense lines). Merged over the
   * record-derived initial data.
   */
  fillEditData?: (
    ctx: DemoCtx,
    record: DemoRecord,
  ) => Record<string, unknown>;
  /** Transform form data before persisting (derived totals, slug…). */
  beforeSave?: (
    ctx: DemoCtx,
    data: Record<string, unknown>,
    operation: 'create' | 'edit',
    record?: DemoRecord,
  ) => Record<string, unknown>;
  /** After create/update hook (notifications, child records…). */
  afterSave?: (
    ctx: DemoCtx,
    record: DemoRecord,
    data: Record<string, unknown>,
    operation: 'create' | 'edit',
  ) => void;
  relationManagers?: RelationManagerDef[];
  /** Manage-related-records page (Posts → Comments). */
  manageRelated?: { slug: string; label: string; manager: RelationManagerDef };
  /** Record sub-navigation (Posts View/Edit/Comments). */
  recordSubNavigation?: boolean;
  /** Global search (DEMO_RESOURCE_INDEX §3): only 5 resources. */
  globalSearch?: {
    attributes: (record: DemoRecord, ctx: DemoCtx) => string[];
    detail?: (record: DemoRecord, ctx: DemoCtx) => { label: string; value: string } | undefined;
    /** 'edit' default; Posts link to view. */
    target?: 'edit' | 'view';
  };
  /** Import/export header actions with documented columns. */
  importColumns?: string[];
  exportColumns?: string[];
  /** Reorderable table (position/sort field). */
  reorderableField?: string;
  contentGrid?: number;
  striped?: boolean;
  /** User-selectable table grouping (groups()); none applied by default
   *  unless defaultGroup is set. */
  groups?: (ctx: DemoCtx) => GroupDef<DemoRecord>[];
  defaultGroup?: string;
  /** stackedOnMobile(): rows stack into cards on small screens. */
  stackedOnMobile?: boolean;
  /** recordClasses(): extra row classes per record (danger tints). */
  recordClasses?: (record: DemoRecord, ctx: DemoCtx) => string | undefined;
  /** Extra predicate limiting list rows (rare). */
  scope?: (record: DemoRecord, ctx: DemoCtx) => boolean;
}

export const BLOCKED_DELETE_MESSAGE =
  "Now, now, don't be cheeky, leave some records for others to play with!";

export function recordTitle(def: ResourceDef, record: DemoRecord): string {
  const value = record[def.recordTitleField];
  // No title attribute (LeaveRequest/Timesheet): Filament falls back
  // to "{Model label} #{key}", never the raw internal id string.
  if (
    value === null ||
    value === undefined ||
    value === '' ||
    String(value) === record.id
  ) {
    const key = record.id.replace(/^[a-z_]+_/, '');
    return `${def.modelLabel} #${key}`;
  }
  return String(value);
}

export function resourceBasePath(def: ResourceDef): string {
  return `/admin/${def.slug}`;
}
