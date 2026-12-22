import { type ReactNode } from 'react';
import { type FilamentColor } from 'filament-ui-react/components/primitives';
import { type IconName } from 'filament-ui-react/components/primitives';
import { type CollectionName } from 'filament-ui-react/state';
import {
  type DemoCtx,
  type DemoRecord,
} from './context';

/* ------------------------------------------------------------------ */
/* Form schema descriptors                                             */
/* ------------------------------------------------------------------ */

export type FieldKind =
  | 'text'
  | 'number'
  | 'email'
  | 'password'
  | 'url'
  | 'tel'
  | 'textarea'
  | 'rich'
  | 'markdown'
  | 'code'
  | 'select'
  | 'multiselect'
  | 'checkbox'
  | 'checkbox-list'
  | 'toggle'
  | 'toggle-buttons'
  | 'radio'
  | 'date'
  | 'datetime'
  | 'time'
  | 'color'
  | 'tags'
  | 'key-value'
  | 'slider'
  | 'file'
  | 'repeater'
  | 'builder'
  | 'hidden'
  | 'placeholder';

export interface FieldOptionDef {
  value: string;
  label: string;
  color?: FilamentColor;
  icon?: IconName;
  description?: string;
}

export interface BuilderBlockDef {
  type: string;
  label: string;
  icon?: IconName;
  fields: FieldDef[];
}

export interface FieldDef {
  /** State/record field name (camelCase, as in src/state/types.ts). */
  name: string;
  kind: FieldKind;
  label?: string;
  hiddenLabel?: boolean;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  helperText?: string;
  placeholder?: string;
  prefix?: string;
  suffix?: string;
  prefixIcon?: IconName;
  suffixIcon?: IconName;
  /** Grid span inside its section: number of columns or 'full'. */
  span?: number | 'full';
  defaultValue?: unknown;
  /* validation (mirrors the documented rules per resource spec) */
  maxLength?: number;
  minLength?: number;
  minValue?: number;
  maxValue?: number;
  integer?: boolean;
  pattern?: RegExp;
  patternMessage?: string;
  /** Unique within the resource collection (ignore current record). */
  unique?: boolean;
  email?: boolean;
  url?: boolean;
  /** Custom rule; return an error message or null. */
  validate?: (value: unknown, data: Record<string, unknown>, ctx: DemoCtx) => string | null;
  /* options */
  /** Option resolver; `data` is the live form state (dependent
   *  selects, e.g. Timesheet task by project) and `parent` the
   *  relation-manager parent record when rendered inside one
   *  (e.g. Customer Payments order scoping). */
  options?:
    | FieldOptionDef[]
    | ((
        ctx: DemoCtx,
        data: Record<string, unknown>,
        parent?: DemoRecord,
      ) => FieldOptionDef[]);
  /** Relationship select: options from a collection. */
  relation?: { collection: CollectionName; labelField?: string };
  searchable?: boolean;
  multiple?: boolean;
  /** Inline create-option modal (createOptionForm): the "+" suffix
   *  action opens a modal with these fields; `create` persists the
   *  record and returns the value to select. */
  createOption?: {
    heading: string;
    submitLabel?: string;
    /** Collection for unique-rule validation of the modal fields. */
    collection?: CollectionName;
    fields: FieldDef[];
    create: (
      ctx: DemoCtx,
      data: Record<string, unknown>,
    ) => string | Promise<string>;
  };
  inline?: boolean;
  /** Option grid columns (CheckboxList columns(n), e.g. Employee skills 5). */
  columns?: number;
  booleanOptions?: { trueLabel: string; falseLabel: string };
  /* file */
  accept?: string[];
  maxFiles?: number;
  /* repeater / builder */
  itemFields?: FieldDef[];
  itemLabel?: string;
  addLabel?: string;
  minItems?: number;
  maxItems?: number;
  blocks?: BuilderBlockDef[];
  /* visibility / reactivity */
  visibleWhen?: (data: Record<string, unknown>, operation: 'create' | 'edit') => boolean;
  /** Live derivation on change (e.g. slug from name on create only). */
  onChangeDerive?: (
    value: unknown,
    data: Record<string, unknown>,
    operation: 'create' | 'edit',
  ) => Record<string, unknown> | null;
  /** Computed display for placeholder fields. */
  content?: (data: Record<string, unknown>, ctx: DemoCtx) => ReactNode;
  rows?: number;
  step?: number;
}

/** A form section (schema Section) or a bare group of fields. */
export interface FormSectionDef {
  heading?: string;
  description?: string;
  icon?: IconName;
  collapsible?: boolean;
  collapsedByDefault?: boolean;
  columns?: number;
  /** Span in the outer form grid (e.g. 2 of 3). */
  span?: number | 'full';
  fields: FieldDef[];
  visibleWhen?: (data: Record<string, unknown>, operation: 'create' | 'edit') => boolean;
}

/** Form layout: sections, optionally arranged in an outer grid / tabs. */
export interface FormSchemaDef {
  /** Outer grid columns (default 1; Products uses 3 with spans 2/1). */
  columns?: number;
  sections: FormSectionDef[];
  /** When set, sections render inside tabs with these labels (1:1 order groups). */
  tabs?: { label: string; icon?: IconName; sectionIndexes: number[] }[];
}

export interface WizardStepDef {
  label: string;
  icon?: IconName;
  description?: string;
  schema: FormSchemaDef;
}
