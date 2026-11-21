import { createRoot, type Root } from 'react-dom/client';
import Badge from '@/components/Badge';
import type { StatusRequest, StatusResponse } from '@/utils/messages';
import { getVideoIdFromUrl, isShortsUrl } from '@/utils/video-id';
import { AnalysisController } from './controller';
import './style.css';

const WATCH_DWELL_MS = 1_000;
const SHORTS_DWELL_MS = 3_000;
const PLACEMENT_CHECK_MS = 1_000;
// YouTube's right-hand column on watch pages (recommendations); unverified against live YouTube.
const SIDEBAR_SELECTOR = 'ytd-watch-flexy #secondary-inner, ytd-watch-flexy #secondary';

/** Returns the sidebar the inline card goes into, or null on pages without one (Shorts, home, search). */
function findSidebar(): Element | null {
  if (isShortsUrl(location.href)) return null;
  return document.querySelector(SIDEBAR_SELECTOR);
}

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  cssInjectionMode: 'ui',
  async main(ctx) {
    let current: { videoId: string; controller: AnalysisController } | null = null;
    let floatingRoot: Root | undefined;
    let inlineRoot: Root | undefined;

    // Floating launcher on <body>: used only on Shorts, which have no sidebar.
    const floating = await createShadowRootUi<Root>(ctx, {
      name: 'ai-script-check-badge',
      position: 'inline',
      anchor: 'body',
      append: 'last',
      onMount(container) {
        floatingRoot = createRoot(container);
        return floatingRoot;
      },
      onRemove(mounted) {
        mounted?.unmount();
        floatingRoot = undefined;
      },
    });
    floating.mount();

    // Card at the top of the sidebar next to the video; mounted and re-mounted by placeInline().
    const inline = await createShadowRootUi<Root>(ctx, {
      name: 'ai-script-check-card',
      position: 'inline',
      anchor: findSidebar,
      append: 'first',
      onMount(container) {
        inlineRoot = createRoot(container);
        return inlineRoot;
      },
      onRemove(mounted) {
        mounted?.unmount();
        inlineRoot = undefined;
      },
    });

    /** Returns true while the inline card's host is in the page inside the current sidebar. */
    const inlinePlaced = () => {
      const sidebar = findSidebar();
      return Boolean(sidebar && inlineRoot && inline.shadowHost.isConnected && sidebar.contains(inline.shadowHost));
    };

    /** Mounts the card into the sidebar when there is one (YouTube renders it late and may replace it), else removes it. */
    const placeInline = (): boolean => {
      if (!current || !findSidebar()) {
        if (inlineRoot) inline.remove();
        return false;
      }
      if (!inlinePlaced()) {
        if (inlineRoot) inline.remove();
        inline.mount();
      }
      return true;
    };

    /**
     * Renders the current video's check: in the sidebar card on watch pages (nothing until YouTube has built the
     * sidebar, so no floating panel flashes on load), and in the floating launcher only on Shorts.
     */
    const render = () => {
      const useInline = placeInline();
      const useFloating = !useInline && isShortsUrl(location.href);
      const badge = (variant: 'inline' | 'floating') =>
        current ? <Badge key={current.videoId} controller={current.controller} variant={variant} /> : null;
      inlineRoot?.render(useInline ? badge('inline') : null);
      floatingRoot?.render(useFloating ? badge('floating') : null);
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
    ctx.addEventListener(document, 'yt-navigate-finish', () => {
      sync();
      render();
    });
    // Re-renders only when the card's placement changed: the sidebar appeared, vanished, or was replaced.
    let wasInline = inlinePlaced();
    ctx.setInterval(() => {
      const isInline = inlinePlaced();
      if (current && (isInline !== wasInline || (!isInline && findSidebar()))) render();
      wasInline = inlinePlaced();
    }, PLACEMENT_CHECK_MS);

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
