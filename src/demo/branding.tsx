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

/**
 * FR monogram: geometric F and R sharing one baseline and bar
 * weight, the R leg leaving its bowl. Simple mark, currentColor
 * so each surface themes it.
 */
export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className="fi-demo-brand-mark"
    >
      <path
        fill="currentColor"
        fillRule="evenodd"
        d="M3 4h12v4.5H7.5V14H13v4.5H7.5V28H3V4zm13 0h13v13h-3.8L30 28h-5.2l-4.3-11H20.5v11H16V4zm4.5 4.5V13h4V8.5h-4z"
      />
    </svg>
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
