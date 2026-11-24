import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnv } from 'vite';
import { defineConfig } from 'wxt';
import { APP_NAME } from './utils/brand';

/**
 * Backend origin the extension may call, read the same way as utils/api.ts reads it: WXT_API_URL from the
 * environment or the .env files for this mode (.env.production holds the deployed Worker), else local dev.
 */
function apiOrigin(mode: string): string {
  const url = loadEnv(mode, process.cwd(), 'WXT_').WXT_API_URL ?? 'http://localhost:8787';
  return new URL(url).origin;
}

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Keep Vite's dependency cache outside Dropbox, which locks files mid-rename and causes EBUSY errors.
  vite: () => ({ cacheDir: join(tmpdir(), 'ai-script-check-vite') }),
  // Dev only: the browser `wxt` opens loads this test video; builds are unaffected.
  webExt: {
    startUrls: ['https://www.youtube.com/watch?v=q6fgVVmdpgY'],
  },
  manifest: ({ mode }) => ({
    name: APP_NAME,
    // Shown as the Chrome Web Store summary.
    description: 'Checks if a YouTube video was written with AI',
    permissions: ['storage'],
    host_permissions: [`${apiOrigin(mode)}/*`],
  }),
});
