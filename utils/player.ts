// Seeks YouTube's player from the isolated content script. Setting currentTime on the page's <video> works from
// the isolated world because the DOM is shared; the selectors are unverified against live YouTube.

/** Returns the video element of the current player: the Shorts player on Shorts pages, else the main player. */
export function findPlayerVideo(doc: Document = document): HTMLVideoElement | null {
  const selectors = location.pathname.startsWith('/shorts/')
    ? ['#shorts-player video', 'ytd-reel-video-renderer[is-active] video', '#movie_player video']
    : ['#movie_player video', 'video.html5-main-video'];
  for (const selector of selectors) {
    const video = doc.querySelector<HTMLVideoElement>(selector);
    if (video) return video;
  }
  // Fall back to the largest video on the page.
  const all = Array.from(doc.querySelectorAll('video'));
  return all.sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] ?? null;
}

/** Jumps the player to a time in seconds and resumes playback; returns false when no player was found. */
export function seekVideo(seconds: number): boolean {
  const video = findPlayerVideo();
  if (!video) return false;
  video.currentTime = Math.max(0, seconds);
  if (video.paused) void video.play().catch(() => {});
  return true;
}
