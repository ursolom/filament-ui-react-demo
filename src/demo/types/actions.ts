import { type FilamentColor } from 'filament-ui-react/components/primitives';
import { type IconName } from 'filament-ui-react/components/primitives';
import {
  type DemoCtx,
  type DemoRecord,
} from './context';
import { type FieldDef } from './form';

/**
 * A documented custom action. The engine turns it into an ActionDef;
 * `form` fields render in the modal, `run` performs the mutation.
 * Returning false / throwing keeps the modal open with a failure toast.
 */
export interface DemoActionDef {
  name: string;
  label: string | ((record: DemoRecord | undefined, ctx: DemoCtx) => string);
  icon?: IconName | ((record: DemoRecord | undefined, ctx: DemoCtx) => IconName | undefined);
  color?: FilamentColor | ((record: DemoRecord | undefined, ctx: DemoCtx) => FilamentColor | undefined);
  variant?: 'button' | 'icon-button' | 'link' | 'badge' | 'grouped';
  outlined?: boolean;
  tooltip?: string;
  badge?: (ctx: DemoCtx) => string | number | undefined;
  keyBinding?: string;
  hidden?: (record: DemoRecord | undefined, ctx: DemoCtx) => boolean;
  disabled?: (record: DemoRecord | undefined, ctx: DemoCtx) => boolean;
  requiresConfirmation?: boolean;
  modalHeading?: string | ((record: DemoRecord | undefined) => string);
  modalDescription?: string;
  modalIcon?: IconName;
  modalWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl' | '4xl' | '5xl' | '6xl' | '7xl' | 'full';
  slideOver?: boolean;
  submitLabel?: string;
  form?: FieldDef[];
  /** Extra modal footer actions (extraModalFooterActions), e.g. the
   *  Orders ship slide-over's ship_and_notify. Run with the modal's
   *  current form data instead of the default submit. */
  extraModalActions?: {
    name: string;
    label: string;
    icon?: IconName;
    color?: FilamentColor;
    outlined?: boolean;
    successTitle?: string;
    run: (
      ctx: DemoCtx,
      record: DemoRecord | undefined,
      data: Record<string, unknown>,
    ) => void | Promise<void>;
  }[];
  fillForm?: (record: DemoRecord | undefined, ctx: DemoCtx) => Record<string, unknown>;
  href?: string | ((record: DemoRecord | undefined, ctx: DemoCtx) => string);
  openInNewTab?: boolean;
  successTitle?: string;
  run?: (
    ctx: DemoCtx,
    record: DemoRecord | undefined,
    data: Record<string, unknown>,
    selected?: DemoRecord[],
  ) => void | Promise<void>;
}
