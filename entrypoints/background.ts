import { handleRequest } from '@/utils/analyze';
import type { BackgroundRequest } from '@/utils/messages';

// Listeners register synchronously and no state lives in memory, because the service worker can stop at any time.
export default defineBackground(() => {
  browser.runtime.onMessage.addListener((message: BackgroundRequest, _sender, sendResponse) => {
    if (message?.type !== 'getCached' && message?.type !== 'analyze') return false;
    handleRequest(message)
      .then(sendResponse)
      .catch((error) => sendResponse({ status: 'error', message: String(error?.message ?? error) }));
    return true;
  });
});
