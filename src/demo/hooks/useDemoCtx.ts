/** Builds the DemoCtx descriptor callbacks receive from the store. */

import { useMemo } from 'react';
import { useNotifications } from 'filament-ui-react/components/notifications';
import { type Navigate } from 'filament-ui-react/layout';
import {
  useAppState,
  useStore,
} from 'filament-ui-react/state/react';
import { sessionUser } from 'filament-ui-react/state';
import {
  type DemoCtx,
  type DemoRecord,
} from '../types';

export function useDemoCtx(navigate: Navigate): DemoCtx {
  const store = useStore();
  const state = useAppState();
  const notifications = useNotifications();
  return useMemo<DemoCtx>(() => {
    const all = (collection: Parameters<DemoCtx['all']>[0], includeTrashed = false) =>
      Object.values(state.entities[collection]).filter(
        (record) =>
          includeTrashed ||
          !(record as { deletedAt?: string | null }).deletedAt,
      ) as unknown as DemoRecord[];
    const get = (collection: Parameters<DemoCtx['get']>[0], id: unknown) =>
      id ? ((state.entities[collection][String(id)] as unknown as DemoRecord) ?? null) : null;
    return {
      store,
      state,
      navigate,
      all,
      get,
      rel: (collection, id, field = 'name') => {
        const record = get(collection, id);
        return record ? String(record[field] ?? '') : '';
      },
      toast: (input) => {
        notifications.toast(input);
      },
      notifyDb: (input) => {
        const user = sessionUser(state);
        if (!user) return;
        store.createNotification({
          userId: user.id,
          title: input.title,
          body: input.body ?? null,
          status: input.status ?? 'info',
          actions: input.actions ?? null,
          readAt: null,
          // Icon rides as an extra field (state type has none yet).
          ...(input.icon ? { icon: input.icon } : {}),
        } as never);
      },
    };
  }, [store, state, navigate, notifications]);
}
