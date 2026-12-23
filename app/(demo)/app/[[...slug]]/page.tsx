import Shell from '../../../../src/next/Shell';

/**
 * Pass the real pathname down so the shell (sidebar + layout)
 * server-renders for this route on first paint; only the page
 * content streams in behind its skeleton.
 */
export default async function Page({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  const { slug } = await params;
  const pathname = slug?.length ? '/app/' + slug.join('/') : '/app';
  return <Shell initialPathname={pathname} />;
}
