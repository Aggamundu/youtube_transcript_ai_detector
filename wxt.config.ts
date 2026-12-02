import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'wxt';
import { APP_NAME, STORE_NAME } from './utils/brand';

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Keep Vite's dependency cache outside Dropbox, which locks files mid-rename and causes EBUSY errors.
  vite: () => ({ cacheDir: join(tmpdir(), 'ai-script-check-vite') }),
  // Dev only: the browser `wxt` opens loads this test video; builds are unaffected.
  webExt: {
    startUrls: ['https://www.youtube.com/watch?v=q6fgVVmdpgY'],
  },
  manifest: {
    name: STORE_NAME,
    // Used where Chrome has little room, such as the toolbar tooltip on some platforms.
    short_name: APP_NAME,
    // Shown as the Chrome Web Store summary.
    description: "Estimates whether a YouTube video's script was written with AI",
    // No host permission for the backend: the Worker allows the extension by CORS (server/src/cors.ts), so its
    // address can change without Chrome disabling the extension until users approve a new permission.
    permissions: ['storage'],
  },
});
