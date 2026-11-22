import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'wxt';
import { APP_NAME } from './utils/brand';

// Backend origin the extension may call; set WXT_API_URL when building for release.
const apiUrl = process.env.WXT_API_URL ?? 'http://localhost:8787';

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
    name: APP_NAME,
    description: 'Estimates whether a YouTube video or Short has an AI-written script. Not proof of authorship.',
    permissions: ['storage'],
    host_permissions: [`${new URL(apiUrl).origin}/*`],
  },
});
