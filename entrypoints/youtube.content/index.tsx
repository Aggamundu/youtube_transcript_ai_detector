import { createRoot, type Root } from 'react-dom/client';
import Badge from '@/components/Badge';
import type { StatusRequest, StatusResponse } from '@/utils/messages';
import { getVideoIdFromUrl, isShortsUrl } from '@/utils/video-id';
import { AnalysisController } from './controller';
import './style.css';

const WATCH_DWELL_MS = 1_000;
const SHORTS_DWELL_MS = 3_000;

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  cssInjectionMode: 'ui',
  async main(ctx) {
    let current: { videoId: string; controller: AnalysisController } | null = null;
    let root: Root | undefined;

    // One floating UI for the whole tab; it stays mounted and is pointed at the current video's controller.
    const ui = await createShadowRootUi<Root>(ctx, {
      name: 'ai-script-check-badge',
      position: 'inline',
      anchor: 'body',
      append: 'last',
      onMount(container) {
        root = createRoot(container);
        return root;
      },
      onRemove(mounted) {
        mounted?.unmount();
        root = undefined;
      },
    });
    ui.mount();

    /** Renders the launcher for the current video, or nothing when the page is not a video. */
    const render = () => {
      root?.render(current ? <Badge controller={current.controller} /> : null);
    };

    /** Swaps in a controller for the video in the URL, disposing the previous one when the video changed. */
    const sync = () => {
      const videoId = getVideoIdFromUrl(location.href);
      if (current && current.videoId === videoId) return;
      current?.controller.dispose();
      current = videoId ? { videoId, controller: new AnalysisController(videoId) } : null;
      render();
      if (current) void current.controller.init(isShortsUrl(location.href) ? SHORTS_DWELL_MS : WATCH_DWELL_MS);
    };

    sync();
    ctx.addEventListener(window, 'wxt:locationchange', sync);
    ctx.addEventListener(document, 'yt-navigate-finish', sync);

    // Lets the popup read the check state of this tab.
    browser.runtime.onMessage.addListener((message: StatusRequest, _sender, sendResponse) => {
      if (message?.type !== 'getStatus') return false;
      const response: StatusResponse = {
        videoId: current?.videoId ?? null,
        state: current?.controller.getState() ?? { phase: 'idle' },
      };
      sendResponse(response);
      return false;
    });
  },
});
