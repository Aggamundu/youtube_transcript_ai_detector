const VIDEO_ID = /^[\w-]{11}$/;

/** Returns true when the string looks like a YouTube video ID. */
export function isVideoId(value: unknown): value is string {
  return typeof value === 'string' && VIDEO_ID.test(value);
}

/** Extracts the video ID from a watch or Shorts URL, or null for any other page. */
export function getVideoIdFromUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.pathname === '/watch') {
    const id = parsed.searchParams.get('v');
    return isVideoId(id) ? id : null;
  }
  const shorts = parsed.pathname.match(/^\/shorts\/([^/]+)/);
  return shorts && isVideoId(shorts[1]) ? shorts[1] : null;
}

/** Returns true when the URL is a Shorts page. */
export function isShortsUrl(url: string): boolean {
  try {
    return new URL(url).pathname.startsWith('/shorts/');
  } catch {
    return false;
  }
}
