const VIDEO_ID = /^[\w-]{11}$/;

/** Returns true when the string looks like a YouTube video ID. */
export function isVideoId(value: unknown): value is string {
  return typeof value === 'string' && VIDEO_ID.test(value);
}

/** Extracts the video ID from a watch URL, or null for any other page (Shorts are not checked). */
export function getVideoIdFromUrl(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.pathname !== '/watch') return null;
  const id = parsed.searchParams.get('v');
  return isVideoId(id) ? id : null;
}
