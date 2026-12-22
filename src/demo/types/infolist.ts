import { type ReactNode } from 'react';
import { type FilamentColor } from 'filament-ui-react/components/primitives';
import { type IconName } from 'filament-ui-react/components/primitives';
import {
  type DemoCtx,
  type DemoRecord,
} from './context';

export interface EntryDef {
  name: string;
  kind?: 'text' | 'badge' | 'icon' | 'image' | 'color' | 'key-value' | 'code';
  label?: string;
  placeholder?: string;
  span?: number | 'full';
  getState?: (record: DemoRecord, ctx: DemoCtx) => unknown;
  format?: (value: unknown, record: DemoRecord, ctx: DemoCtx) => ReactNode;
  color?: FilamentColor | ((value: unknown, record: DemoRecord) => FilamentColor | undefined);
  icon?: IconName | ((value: unknown, record: DemoRecord) => IconName | undefined);
  money?: string;
  date?: boolean;
  dateTime?: boolean;
  since?: boolean;
  copyable?: boolean;
  url?: (record: DemoRecord) => string | undefined;
  /** Repeatable entry: value is an array of item records. */
  repeatable?: { entries: EntryDef[]; columns?: number };
}

export interface InfolistSectionDef {
  heading?: string;
  description?: string;
  icon?: IconName;
  collapsible?: boolean;
  columns?: number;
  span?: number | 'full';
  entries: EntryDef[];
}

export interface InfolistSchemaDef {
  columns?: number;
  sections: InfolistSectionDef[];
  tabs?: { label: string; icon?: IconName; sectionIndexes: number[] }[];
}
