import { createRoot, type Root } from 'react-dom/client';
import Badge from '@/components/Badge';
import type { StatusRequest, StatusResponse } from '@/utils/messages';
import { getVideoIdFromUrl, isShortsUrl } from '@/utils/video-id';
import { AnalysisController } from './controller';
import './style.css';

// These anchors are unverified against the live site; confirm them in a browser before relying on them.
const WATCH_ANCHOR = 'ytd-watch-metadata #title';
const SHORTS_ANCHOR = 'ytd-reel-video-renderer[is-active]';
const WATCH_DWELL_MS = 1_000;
const SHORTS_DWELL_MS = 3_000;

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  cssInjectionMode: 'ui',
  main(ctx) {
    let current: { videoId: string; controller: AnalysisController; ui?: { remove(): void } } | null = null;

    /** Removes the current badge and stops its controller. */
    const teardown = () => {
      current?.controller.dispose();
      current?.ui?.remove();
      current = null;
    };

    /** Mounts a badge for the video in the URL, replacing the previous one when the video changed. */
    const sync = async () => {
      const videoId = getVideoIdFromUrl(location.href);
      if (current?.videoId === videoId) return;
      teardown();
      if (!videoId) return;

      const shorts = isShortsUrl(location.href);
      const controller = new AnalysisController(videoId);
      const entry = { videoId, controller } as NonNullable<typeof current>;
      current = entry;

      const ui = await createShadowRootUi<Root>(ctx, {
        name: 'ai-script-check-badge',
        position: 'inline',
        anchor: shorts ? SHORTS_ANCHOR : WATCH_ANCHOR,
        append: 'last',
        onMount(container) {
          const root = createRoot(container);
          root.render(<Badge controller={controller} variant={shorts ? 'shorts' : 'watch'} />);
          return root;
        },
        onRemove(root) {
          root?.unmount();
        },
      });

      // The page may have navigated while the UI was being created.
      if (current !== entry) {
        ui.remove();
        return;
      }
      entry.ui = ui;
      ui.autoMount();
      void controller.init(shorts ? SHORTS_DWELL_MS : WATCH_DWELL_MS);
    };

    void sync();
    ctx.addEventListener(window, 'wxt:locationchange', () => void sync());
    ctx.addEventListener(document, 'yt-navigate-finish', () => void sync());

    // Lets the popup read the badge state of this tab.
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
