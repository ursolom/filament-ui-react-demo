import App from '../App';

/**
 * Server-rendered entry: the App shell (sidebar + layout) is part
 * of the first HTML paint for `initialPathname`; page content
 * streams in behind content-region skeletons — never a
 * full-page loading fallback.
 * The panel token variant rides along in App (data-theme), so
 * first paint already uses the right accent.
 */
export default function Shell({
  initialPathname,
}: {
  initialPathname: string;
}) {
  return <App initialPathname={initialPathname} />;
}
