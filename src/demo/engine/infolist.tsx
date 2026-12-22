/** Infolist (view page) rendering from descriptor entry schemas. */

import { type ReactNode } from 'react';
import { IconEntry } from 'filament-ui-react/components/infolists';
import { ImageEntry } from 'filament-ui-react/components/infolists';
import { ColorEntry } from 'filament-ui-react/components/infolists';
import { CodeEntry } from 'filament-ui-react/components/infolists';
import { KeyValueEntry } from 'filament-ui-react/components/infolists';
import { TextEntry } from 'filament-ui-react/components/infolists';
import { Section } from 'filament-ui-react/components/schemas';
import { Tabs } from 'filament-ui-react/components/schemas';
import {
  formatDateDisplay,
  formatMoney,
} from '../lib/formatting';
import {
  type DemoCtx,
  type DemoRecord,
  type EntryDef,
  type InfolistSchemaDef,
} from '../types';

function EntryRenderer({
  entry,
  record,
  ctx,
}: {
  entry: EntryDef;
  record: DemoRecord;
  ctx: DemoCtx;
}) {
  const raw = entry.getState ? entry.getState(record, ctx) : record[entry.name];
  if (entry.repeatable) {
    const items = Array.isArray(raw) ? (raw as DemoRecord[]) : [];
    return (
      <div className="fi-demo-entry-repeatable">
        {entry.label && <div className="fi-demo-entry-label">{entry.label}</div>}
        {items.length === 0 ? (
          <div className="fi-demo-entry-placeholder">{entry.placeholder ?? '—'}</div>
        ) : (
          items.map((item, i) => (
            <div
              key={String(item.id ?? i)}
              className="fi-demo-form-grid"
              style={{ ['--fi-demo-cols' as string]: entry.repeatable!.columns ?? 1 }}
            >
              {entry.repeatable!.entries.map((sub) => (
                <EntryRenderer key={sub.name} entry={sub} record={item} ctx={ctx} />
              ))}
            </div>
          ))
        )}
      </div>
    );
  }
  const formatted = entry.format
    ? entry.format(raw, record, ctx)
    : entry.money
      ? formatMoney(raw, entry.money)
      : entry.date && raw
        ? formatDateDisplay(raw)
        : entry.dateTime && raw
          ? `${formatDateDisplay(raw)}, ${new Date(String(raw)).toLocaleTimeString('en-US', { timeStyle: 'short' })}`
          : raw;
  const color =
    typeof entry.color === 'function' ? entry.color(raw, record) : entry.color;
  const icon =
    (typeof entry.icon === 'function' ? entry.icon(raw, record) : entry.icon) ??
    (entry.date || entry.dateTime ? 'o-calendar' : undefined);
  switch (entry.kind) {
    case 'icon':
      return (
        <IconEntry
          name={entry.name}
          label={entry.label}
          value={raw as boolean | string | null}
          boolean={typeof raw === 'boolean'}
          trueIcon={icon}
          trueColor={color}
          placeholder={entry.placeholder}
        />
      );
    case 'image':
      return (
        <ImageEntry
          name={entry.name}
          label={entry.label}
          src={(raw as string | string[] | null) ?? null}
          placeholder={entry.placeholder}
        />
      );
    case 'color':
      return (
        <ColorEntry
          name={entry.name}
          label={entry.label}
          value={(raw as string | null) ?? null}
          placeholder={entry.placeholder}
        />
      );
    case 'code':
      return (
        <CodeEntry
          name={entry.name}
          label={entry.label}
          code={(raw as string | null) ?? null}
          placeholder={entry.placeholder}
        />
      );
    case 'key-value':
      return (
        <KeyValueEntry
          name={entry.name}
          label={entry.label}
          data={(raw as Record<string, string> | null) ?? null}
          placeholder={entry.placeholder}
        />
      );
    default:
      return (
        <TextEntry
          name={entry.name}
          label={entry.label}
          value={
            formatted === null || formatted === undefined
              ? null
              : (formatted as string | number | boolean | (string | number)[])
          }
          badge={entry.kind === 'badge'}
          color={color}
          icon={icon}
          copyable={entry.copyable}
          placeholder={entry.placeholder}
          href={entry.url ? entry.url(record) : undefined}
        />
      );
  }
}

export function InfolistRenderer({
  schema,
  record,
  ctx,
}: {
  schema: InfolistSchemaDef;
  record: DemoRecord;
  ctx: DemoCtx;
}) {
  const renderSections = (indexes: number[]): ReactNode => (
    <div
      className="fi-demo-form-grid fi-demo-form-outer"
      style={{ ['--fi-demo-cols' as string]: schema.columns ?? 1 }}
    >
      {indexes.map((index) => {
        const section = schema.sections[index];
        if (!section) return null;
        const body = (
          <div
            className="fi-demo-form-grid"
            style={{ ['--fi-demo-cols' as string]: section.columns ?? 1 }}
          >
            {section.entries.map((entry) => (
              <div
                key={entry.name}
                className="fi-demo-form-cell"
                style={
                  entry.span === 'full'
                    ? { gridColumn: '1 / -1' }
                    : entry.span
                      ? { gridColumn: `span ${entry.span}` }
                      : undefined
                }
              >
                <EntryRenderer entry={entry} record={record} ctx={ctx} />
              </div>
            ))}
          </div>
        );
        return (
          <div
            key={index}
            className="fi-demo-form-cell"
            style={
              section.span === 'full'
                ? { gridColumn: '1 / -1' }
                : section.span
                  ? { gridColumn: `span ${section.span}` }
                  : undefined
            }
          >
            {section.heading || section.description || section.icon ? (
              <Section
                heading={section.heading}
                description={section.description}
                icon={section.icon}
                collapsible={section.collapsible}
              >
                {body}
              </Section>
            ) : (
              <Section>{body}</Section>
            )}
          </div>
        );
      })}
    </div>
  );
  if (schema.tabs?.length) {
    return (
      <Tabs
        tabs={schema.tabs.map((tab, i) => ({
          id: `tab-${i}`,
          label: tab.label,
          icon: tab.icon,
          content: renderSections(tab.sectionIndexes),
        }))}
      />
    );
  }
  return <>{renderSections(schema.sections.map((_, i) => i))}</>;
}
