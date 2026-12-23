/** Demo descriptor context: record shape + everything callbacks receive. */

import { type IconName } from 'filament-ui-react/components/primitives';
import {
  type AppState,
  type CollectionName,
} from 'filament-ui-react/state';
import { type Store } from 'filament-ui-react/state';

export type DemoRecord = { id: string } & Record<string, unknown>;
export type Navigate = (path: string) => void;

/** Everything a descriptor callback needs: store, state snapshot, router. */
export interface DemoCtx {
  store: Store;
  state: AppState;
  navigate: Navigate;
  /** All records of a collection (soft-deleted excluded unless asked). */
  all: (collection: CollectionName, includeTrashed?: boolean) => DemoRecord[];
  get: (collection: CollectionName, id: unknown) => DemoRecord | null;
  /** Display label of a related record, e.g. rel('brands', r.brandId, 'name'). */
  rel: (collection: CollectionName, id: unknown, field?: string) => string;
  /** Toast via the notifications system (NOTIF-001). */
  toast: (input: {
    title: string;
    body?: string;
    status?: 'success' | 'warning' | 'danger' | 'info' | 'gray';
    icon?: IconName;
  }) => void;
  /** Database notification to the session user (bell). */
  notifyDb: (input: {
    title: string;
    body?: string;
    icon?: IconName;
    status?: 'success' | 'warning' | 'danger' | 'info' | 'gray';
    actions?: { id: string; label: string; href: string }[];
  }) => void;
}
