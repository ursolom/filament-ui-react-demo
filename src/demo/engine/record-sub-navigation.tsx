/** Record sub-navigation tabs (Posts View/Edit/Comments). */

import { type ReactNode } from 'react';
import {
  type DemoCtx,
  type DemoRecord,
  type ResourceDef,
  resourceBasePath,
} from '../types';

export function subNavigation(
  def: ResourceDef,
  record: DemoRecord,
  ctx: DemoCtx,
  active: 'view' | 'edit' | 'related',
): ReactNode {
  if (!def.recordSubNavigation) return undefined;
  const base = resourceBasePath(def);
  const items = [
    { id: 'view', label: 'View', href: `${base}/${record.id}` },
    { id: 'edit', label: 'Edit', href: `${base}/${record.id}/edit` },
    ...(def.manageRelated
      ? [
          {
            id: 'related',
            label: def.manageRelated.label,
            href: `${base}/${record.id}/${def.manageRelated.slug}`,
          },
        ]
      : []),
  ];
  return (
    <nav className="fi-demo-subnav" aria-label="Record">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="fi-demo-subnav-item"
          aria-current={item.id === active ? 'page' : undefined}
          data-active={item.id === active || undefined}
          onClick={() => ctx.navigate(item.href)}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}
