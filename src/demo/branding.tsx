/**
 * filament-ui-react branding for the demo (0.1.10 release).
 *
 * Single source for the product name, version and outbound links
 * shown in the Welcome info widget, auth
 * screens and document metadata — the demo no longer points at
 * filamentphp.com / the PHP package version.
 */

export const BRAND_NAME = 'filament-ui-react';
export const BRAND_VERSION = '0.1.10';

export const BRAND_LINKS = [
  { label: 'npm', href: 'https://www.npmjs.com/package/filament-ui-react' },
  { label: 'Docs', href: 'https://filament-ui-react.vercel.app/docs' },
  { label: 'GitHub', href: 'https://github.com/ursolom/filament-ui-react' },
] as const;

/** Official filament-ui-react logo (public/logo.svg). */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/logo.svg"
      alt=""
      width={size}
      height={size}
      aria-hidden="true"
      className="fi-demo-brand-mark"
    />
  );
}

/** Mark + wordmark lockup (auth screens, info widget heading). */
export function BrandLogo({ size = 28 }: { size?: number }) {
  return (
    <span className="fi-demo-brand-logo">
      <BrandMark size={size} />
      <span>{BRAND_NAME}</span>
    </span>
  );
}
