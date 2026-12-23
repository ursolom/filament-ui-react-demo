/** Renders a descriptor form schema (sections, tabs, rail layout). */

import { type ReactNode } from 'react';
import { Section } from 'filament-ui-react/components/schemas';
import { Tabs } from 'filament-ui-react/components/schemas';
import {
  type DemoCtx,
  type DemoRecord,
  type FormSchemaDef,
  type FormSectionDef,
} from '../../types';
import { FieldRenderer } from './FieldRenderer';
import {
  type FormData,
  type FormErrors,
} from './form-data';

function SectionRenderer({
  section,
  data,
  errors,
  ctx,
  operation,
  onChange,
  parent,
  bare = false,
}: {
  section: FormSectionDef;
  data: FormData;
  errors: FormErrors;
  ctx: DemoCtx;
  operation: 'create' | 'edit';
  onChange: (patch: FormData) => void;
  parent?: DemoRecord;
  /** Tab content: fields directly in the tab panel, no inner Section. */
  bare?: boolean;
}) {
  if (section.visibleWhen && !section.visibleWhen(data, operation)) return null;
  const columns = section.columns ?? 1;
  const body = (
    <div
      className="fi-demo-form-grid"
      style={{ ['--fi-demo-cols' as string]: columns }}
    >
      {section.fields.map((field) => (
        <div
          key={field.name}
          className="fi-demo-form-cell"
          style={
            field.span === 'full'
              ? { gridColumn: '1 / -1' }
              : field.span
                ? { gridColumn: `span ${field.span}` }
                : undefined
          }
        >
          <FieldRenderer
            field={field}
            data={data}
            errors={errors}
            ctx={ctx}
            operation={operation}
            onChange={onChange}
            parent={parent}
          />
        </div>
      ))}
    </div>
  );
  if (bare) return body;
  if (!section.heading && !section.description && !section.icon) {
    return <Section>{body}</Section>;
  }
  return (
    <Section
      heading={section.heading}
      description={section.description}
      icon={section.icon}
      collapsible={section.collapsible}
      collapsed={section.collapsedByDefault}
    >
      {body}
    </Section>
  );
}

export interface FormRendererProps {
  schema: FormSchemaDef;
  data: FormData;
  errors: FormErrors;
  ctx: DemoCtx;
  operation: 'create' | 'edit';
  onChange: (patch: FormData) => void;
  /** Relation-manager parent record, for scoped option resolvers. */
  parent?: DemoRecord;
}

export function FormRenderer({ schema, data, errors, ctx, operation, onChange, parent }: FormRendererProps) {
  const renderSection = (index: number, bare = false): ReactNode => {
    const section = schema.sections[index];
    if (!section) return null;
    return (
      <SectionRenderer
        key={index}
        section={section}
        data={data}
        errors={errors}
        ctx={ctx}
        operation={operation}
        onChange={onChange}
        parent={parent}
        bare={bare}
      />
    );
  };
  const renderSections = (allIndexes: number[], bare = false): ReactNode => {
    // Hidden sections (edit-only meta rail on create) must not reserve
    // rail space: simple create forms span the full width (official
    // main section lg:3 on create / lg:2 on edit).
    const indexes = allIndexes.filter((i) => {
      const section = schema.sections[i];
      return section && (!section.visibleWhen || section.visibleWhen(data, operation));
    });
    // Rail pattern: 3-column schema mixing span-2 main sections with
    // span-1 rail sections (official product form: main 800 + rail
    // 384, gap 24, top-aligned). Grid auto-placement strands the
    // rail under the main column, so partition into two stacked
    // columns, preserving order within each.
    const spans = indexes.map((i) => schema.sections[i]?.span);
    if (
      (schema.columns ?? 1) === 3 &&
      spans.includes(2) &&
      spans.includes(1) &&
      !spans.includes('full')
    ) {
      const main = indexes.filter((i) => schema.sections[i]?.span !== 1);
      const rail = indexes.filter((i) => schema.sections[i]?.span === 1);
      return (
        <div className="fi-demo-form-rail">
          <div className="fi-demo-form-column">{main.map((i) => renderSection(i, bare))}</div>
          <div className="fi-demo-form-column">{rail.map((i) => renderSection(i, bare))}</div>
        </div>
      );
    }
    return (
    <div
      className="fi-demo-form-grid fi-demo-form-outer"
      style={{ ['--fi-demo-cols' as string]: schema.columns ?? 1 }}
    >
      {indexes.map((index) => {
        const section = schema.sections[index];
        if (!section) return null;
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
            <SectionRenderer
              bare={bare}
              section={section}
              data={data}
              errors={errors}
              ctx={ctx}
              operation={operation}
              onChange={onChange}
              parent={parent}
            />
          </div>
        );
      })}
    </div>
    );
  };

  if (schema.tabs?.length) {
    return (
      <Tabs
        tabs={schema.tabs.map((tab, i) => {
          // Validation errors in a hidden tab are invisible without
          // a badge: the submit toast says "fix highlighted fields"
          // but nothing on screen is highlighted.
          const errorCount = tab.sectionIndexes.reduce(
            (count, sectionIndex) =>
              count +
              (schema.sections[sectionIndex]?.fields.filter(
                (field) => errors[field.name],
              ).length ?? 0),
            0,
          );
          return {
            id: `tab-${i}`,
            label: tab.label,
            icon: tab.icon,
            badge: errorCount > 0 ? errorCount : undefined,
            badgeColor: 'danger' as const,
            content: renderSections(tab.sectionIndexes, true),
          };
        })}
      />
    );
  }
  return <>{renderSections(schema.sections.map((_, i) => i))}</>;
}
