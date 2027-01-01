// Where a player first came from. Shared by the browser and the server.
//
// Tag a link by adding ?from=name, one name per post:
//   https://<site>/?from=reddit-puzzles

const MAX_LENGTH = 40;

/** A tidy source name (lowercase letters, digits, dots, dashes), or null. */
export function cleanSource(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, MAX_LENGTH).replace(/^[-.]+|[-.]+$/g, '');
  return cleaned || null;
}

/** The source for a first visit: the link's tag, else the referring site, else "direct". */
export function sourceFor(pageUrl: string, referrer: string): string {
  const page = new URL(pageUrl);
  const tag = cleanSource(page.searchParams.get('from'));
  if (tag) return tag;
  try {
    const host = new URL(referrer).hostname.replace(/^www\./, '');
    if (host === 'reddit.com' || host.endsWith('.reddit.com') || host === 'com.reddit.frontpage') return 'reddit';
    if (host && host !== page.hostname.replace(/^www\./, '')) return cleanSource(host) ?? 'direct';
  } catch {
    // No referrer.
  }
  return 'direct';
}
