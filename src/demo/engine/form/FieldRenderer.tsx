/** Renders one descriptor field kind via the Phase 3 forms components. */

import { useCallback, useRef, useState } from 'react';
import { Button } from 'filament-ui-react/components/primitives';
import {
  Builder,
  Checkbox,
  CheckboxList,
  CodeEditor,
  ColorPicker,
  DatePicker,
  DateTimePicker,
  FileUpload,
  Hidden,
  KeyValue,
  MarkdownEditor,
  Placeholder,
  Radio,
  Repeater,
  RichEditor,
  Select,
  Slider,
  TagsInput,
  Textarea,
  TextInput,
  TimePicker,
  Toggle,
  ToggleButtons,
  type UploadedFileItem,
} from 'filament-ui-react/components/forms';
import {
  type DemoCtx,
  type DemoRecord,
  type FieldDef,
} from '../../types';
import {
  type FormData,
  type FormErrors,
  coerceData,
  defaultFor,
  optionsFor,
} from './form-data';
import { fetchOptions } from '../../lib/data-api';
import { demoResumableUpload } from '../../lib/resumable-upload';
import { validateFields } from './validation';

/**
 * Inline create-option modal body (createOptionForm): descriptor
 * fields + Cancel/submit footer. On success the created value is
 * selected in the owning select and the modal closes.
 */
function CreateOptionForm({
  field,
  ctx,
  close,
  onCreated,
}: {
  field: FieldDef;
  ctx: DemoCtx;
  close: () => void;
  onCreated: (value: string) => void;
}) {
  const createOption = field.createOption!;
  const [data, setData] = useState<FormData>(() =>
    Object.fromEntries(
      createOption.fields.map((f) => [f.name, defaultFor(f)]),
    ),
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const submit = async () => {
    const validation = validateFields(createOption.fields, data, ctx, {
      collection: createOption.collection,
      operation: 'create',
    });
    setErrors(validation);
    if (Object.keys(validation).length) return;
    setSubmitting(true);
    try {
      const value = await createOption.create(
        ctx,
        coerceData(createOption.fields, data),
      );
      onCreated(value);
      close();
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <div>
      <div className="fi-demo-form-grid" style={{ ['--fi-demo-cols' as string]: 1 }}>
        {createOption.fields.map((subField) => (
          <div key={subField.name} className="fi-demo-form-cell">
            <FieldRenderer
              field={subField}
              data={data}
              errors={errors}
              ctx={ctx}
              operation="create"
              onChange={(patch) => setData((prev) => ({ ...prev, ...patch }))}
            />
          </div>
        ))}
      </div>
      <div
        style={{
          display: 'flex',
          gap: '0.75rem',
          marginTop: '1.5rem',
        }}
      >
        <Button color="gray" disabled={submitting} onClick={close}>
          Cancel
        </Button>
        <Button processing={submitting} onClick={() => void submit()}>
          {createOption.submitLabel ?? createOption.heading}
        </Button>
      </div>
    </div>
  );
}

export interface FieldRenderProps {
  field: FieldDef;
  data: FormData;
  errors: FormErrors;
  ctx: DemoCtx;
  operation: 'create' | 'edit';
  onChange: (patch: FormData) => void;
  /** Relation-manager parent record, for scoped option resolvers. */
  parent?: DemoRecord;
}

export function FieldRenderer({ field, data, errors, ctx, operation, onChange, parent }: FieldRenderProps) {
  if (field.visibleWhen && !field.visibleWhen(data, operation)) return null;
  const value = data[field.name];
  const set = (next: unknown) => {
    const patch: FormData = { [field.name]: next };
    if (field.onChangeDerive) {
      const derived = field.onChangeDerive(next, { ...data, ...patch }, operation);
      if (derived) Object.assign(patch, derived);
    }
    onChange(patch);
  };
  const base = {
    name: field.name,
    label: field.label,
    hiddenLabel: field.hiddenLabel,
    required: field.required,
    disabled: field.disabled,
    helperText: field.helperText,
    placeholder: field.placeholder,
    error: errors[field.name],
  };
  const options = optionsFor(field, ctx, data, parent);
  // Relation selects search server-side: the Select component
  // debounces (searchDebounce) and calls this loader with the
  // query; the options endpoint answers limit+query DTOs. The
  // currently selected option(s) are prepended from the local
  // store so the closed control always shows its label, and a
  // failed fetch falls back to the local options.
  // Stable loader identity: Select loads async options on mount to
  // resolve the selected label, and a new function per render would
  // refetch in a loop. Latest closure lives in a ref.
  const relationLoaderRef = useRef<
    ((query: string) => Promise<unknown>) | undefined
  >(undefined);
  relationLoaderRef.current = field.relation
    ? async (query: string) => {
        const fetched = await fetchOptions(
          field.relation!.collection,
          query,
          field.relation!.labelField,
        );
        if (!fetched.length) return options;
        const selected = (Array.isArray(value) ? value : [value])
          .filter((v): v is string => typeof v === 'string' && v !== '')
          .map((v) => options.find((o) => o.value === v))
          .filter((o): o is NonNullable<typeof o> => Boolean(o));
        const seen = new Set(selected.map((o) => o.value));
        return [...selected, ...fetched.filter((o) => !seen.has(o.value))];
      }
    : undefined;
  const relationOptions = useCallback(
    (query: string) =>
      relationLoaderRef.current
        ? (relationLoaderRef.current(query) as Promise<never>)
        : Promise.resolve([] as never),
    [],
  );

  switch (field.kind) {
    case 'hidden':
      return (
        <Hidden
          name={field.name}
          value={value as string | number | boolean | null | undefined}
        />
      );
    case 'placeholder':
      return (
        <Placeholder
          name={field.name}
          label={field.label}
          hiddenLabel={field.hiddenLabel}
          helperText={field.helperText}
          content={field.content ? field.content(data, ctx) : String(value ?? '—')}
        />
      );
    case 'textarea':
      return (
        <Textarea
          {...base}
          value={(value as string | null) ?? null}
          onChange={(v) => set(v)}
          rows={field.rows}
        />
      );
    case 'rich':
      return (
        <RichEditor
          {...base}
          value={(value as string | null) ?? null}
          onChange={(v) => set(v)}
        />
      );
    case 'markdown':
      return (
        <MarkdownEditor
          {...base}
          value={(value as string | null) ?? null}
          onChange={(v) => set(v)}
        />
      );
    case 'code':
      return (
        <CodeEditor
          {...base}
          value={(value as string | null) ?? null}
          onChange={(v) => set(v)}
        />
      );
    case 'select':
    case 'multiselect':
      return (
        <Select
          {...base}
          value={
            field.multiple || field.kind === 'multiselect'
              ? ((value as string[] | null) ?? [])
              : ((value as string | null) ?? null)
          }
          onChange={(v) => set(v)}
          options={field.relation ? relationOptions : options}
          multiple={field.multiple || field.kind === 'multiselect'}
          searchable={field.searchable ?? Boolean(field.relation)}
          searchDebounce={300}
          createOptionModalHeading={field.createOption?.heading}
          createOptionForm={
            field.createOption
              ? ({ close }) => (
                  <CreateOptionForm
                    field={field}
                    ctx={ctx}
                    close={close}
                    onCreated={(created) => set(created)}
                  />
                )
              : undefined
          }
        />
      );
    case 'checkbox':
      return (
        <Checkbox {...base} checked={Boolean(value)} onChange={(v) => set(v)} />
      );
    case 'toggle':
      return <Toggle {...base} checked={Boolean(value)} onChange={(v) => set(v)} />;
    case 'checkbox-list':
      return (
        <CheckboxList
          {...base}
          value={(value as string[] | null) ?? []}
          onChange={(v) => set(v)}
          options={options}
          columns={field.columns}
        />
      );
    case 'radio':
      return (
        <Radio
          {...base}
          value={(value as string | boolean | null) ?? null}
          onChange={(v) => set(v)}
          options={options.length ? options : undefined}
          boolean={options.length === 0}
        />
      );
    case 'toggle-buttons':
      return (
        <ToggleButtons
          {...base}
          value={(value as string | boolean | null) ?? null}
          onChange={(v) => set(v)}
          options={options.length ? options : undefined}
          boolean={options.length === 0}
          trueLabel={field.booleanOptions?.trueLabel}
          falseLabel={field.booleanOptions?.falseLabel}
          inline={field.inline}
        />
      );
    case 'date':
      return (
        <DatePicker
          {...base}
          value={(value as string | null) ?? null}
          onChange={(v) => set(v)}
          suffixIcon={field.suffixIcon ?? 'o-calendar'}
        />
      );
    case 'datetime':
      return (
        <DateTimePicker
          {...base}
          value={(value as string | null) ?? null}
          onChange={(v) => set(v)}
          suffixIcon={field.suffixIcon ?? 'o-calendar'}
        />
      );
    case 'time':
      return (
        <TimePicker
          {...base}
          value={(value as string | null) ?? null}
          onChange={(v) => set(v)}
        />
      );
    case 'color':
      return (
        <ColorPicker
          {...base}
          value={(value as string | null) ?? null}
          onChange={(v) => set(v)}
        />
      );
    case 'tags':
      return (
        <TagsInput
          {...base}
          value={(value as string[] | null) ?? []}
          onChange={(v) => set(v)}
        />
      );
    case 'key-value':
      return (
        <KeyValue
          {...base}
          value={(value as Record<string, string> | null) ?? {}}
          onChange={(v) => set(v)}
        />
      );
    case 'slider':
      return (
        <Slider
          {...base}
          value={typeof value === 'number' ? value : (field.minValue ?? 0)}
          onChange={(v) => set(Array.isArray(v) ? v[0] : v)}
          min={field.minValue ?? 0}
          max={field.maxValue ?? 100}
          step={field.step}
        />
      );
    case 'file':
      // Every demo file field (Product images, Post image,
      // Expense receipt) uploads for real through the resumable
      // chunked endpoints; the package renders progress plus
      // pause/resume/cancel/retry and the interrupted-session
      // banner. See lib/resumable-upload.ts for chunk size,
      // auth/tenant and the persisted storage key.
      return (
        <FileUpload
          {...base}
          value={(value as UploadedFileItem | UploadedFileItem[] | null) ?? null}
          onChange={(v) => set(v)}
          multiple={field.multiple || (field.maxFiles ?? 1) > 1}
          accept={field.accept}
          maxFiles={field.maxFiles}
          reorderable={field.multiple || (field.maxFiles ?? 1) > 1}
          upload={demoResumableUpload()}
        />
      );
    case 'repeater': {
      const items = ((value as FormData[] | null) ?? []).map((item, i) => ({
        ...item,
        id: String(item.id ?? `item-${i}`),
      }));
      return (
        <Repeater
          {...base}
          value={items}
          onChange={(v) => set(v)}
          createItem={() => {
            const item: FormData = { id: `item-${Date.now()}-${Math.random()}` };
            for (const sub of field.itemFields ?? []) item[sub.name] = defaultFor(sub);
            return item as { id: string } & FormData;
          }}
          addActionLabel={field.addLabel}
          renderItem={(item, _index, updateItem) => (
            <div className="fi-demo-repeater-item">
              {(field.itemFields ?? []).map((sub) => (
                <FieldRenderer
                  key={sub.name}
                  field={sub}
                  data={item as FormData}
                  errors={{}}
                  ctx={ctx}
                  operation={operation}
                  parent={parent}
                  onChange={(patch) => updateItem(patch)}
                />
              ))}
            </div>
          )}
        />
      );
    }
    case 'builder': {
      const items = ((value as { id: string; type: string; data: FormData }[] | null) ?? []);
      return (
        <Builder
          {...base}
          value={items}
          onChange={(v) => set(v)}
          blocks={(field.blocks ?? []).map((block) => ({
            type: block.type,
            label: block.label,
            icon: block.icon,
            render: (blockData: FormData, updateData: (patch: FormData) => void) => (
              <div className="fi-demo-repeater-item">
                {block.fields.map((sub) => (
                  <FieldRenderer
                    key={sub.name}
                    field={sub}
                    data={blockData}
                    errors={{}}
                    ctx={ctx}
                    operation={operation}
                    parent={parent}
                    onChange={updateData}
                  />
                ))}
              </div>
            ),
          }))}
        />
      );
    }
    default:
      return (
        <TextInput
          {...base}
          type={
            field.kind === 'number'
              ? 'number'
              : field.kind === 'email'
                ? 'email'
                : field.kind === 'password'
                  ? 'password'
                  : field.kind === 'url'
                    ? 'url'
                    : field.kind === 'tel'
                      ? 'tel'
                      : 'text'
          }
          value={(value as string | number | null) ?? null}
          onChange={(v) => set(v)}
          prefix={field.prefix}
          suffix={field.suffix}
          prefixIcon={field.prefixIcon}
          suffixIcon={field.suffixIcon}
          maxLength={field.maxLength}
          min={field.minValue}
          max={field.maxValue}
          step={field.step}
        />
      );
  }
}
