/**
 * filament-ui-react branding for the demo (0.1.0 release).
 *
 * Single source for the product name, version and outbound links
 * shown in the sidebar footer, the Welcome info widget, auth
 * screens and document metadata — the demo no longer points at
 * filamentphp.com / the PHP package version.
 */

export const BRAND_NAME = 'filament-ui-react';
export const BRAND_VERSION = '0.1.0';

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

/**
 * Sidebar footer block (AppShell `sidebarEnd` slot): product +
 * version line over the npm / Docs / GitHub links. Hidden in the
 * collapsed rail via demo.css — there is no room for text there.
 */
export function BrandFooterLinks() {
  return (
    <div className="fi-demo-brand-footer">
      <div className="fi-demo-brand-footer-version">
        <BrandMark size={16} />
        <span>
          {BRAND_NAME} <span className="fi-demo-brand-footer-num">{BRAND_VERSION}</span>
        </span>
      </div>
      <nav aria-label={`${BRAND_NAME} links`} className="fi-demo-brand-footer-links">
        {BRAND_LINKS.map((link) => (
          <a key={link.href} href={link.href} target="_blank" rel="noopener noreferrer">
            {link.label}
          </a>
        ))}
      </nav>
    </div>
  );
}
