import { track } from '@/utils/analytics';
import { handleRequest } from '@/utils/analyze';
import type { BackgroundRequest, PopupOpenedMessage } from '@/utils/messages';

// Listeners register synchronously and no state lives in memory, because the service worker can stop at any time.
export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: BackgroundRequest | PopupOpenedMessage, _sender, sendResponse) => {
    if (message?.type === 'popupOpened') {
      void track('popup_opened');
      return false;
    }
    if (message?.type !== 'getCached' && message?.type !== 'analyze') return false;
    handleRequest(message)
      .then(sendResponse)
      .catch((error) => sendResponse({ status: 'error', message: String(error?.message ?? error) }));
    return true;
  });

  // Daily heartbeat: sent at most once per UTC day, when the browser starts or the extension is installed or updated
  // (any other event that day also sends it first if it has not gone yet).
  browser.runtime.onStartup.addListener(() => void track('daily_active'));
  browser.runtime.onInstalled.addListener(() => void track('daily_active'));
});
