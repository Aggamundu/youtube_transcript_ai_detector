// Which scoring server this build talks to. To test a server, change SERVER below, run `npm run build`, and reload
// the unpacked extension (.output/chrome-mv3) in chrome://extensions. Set it back to 'default' before a release:
// `npm test` fails while it is anything else.
//
//   'default'    - the build's normal address: localhost for `npm run dev`, WXT_API_URL from .env.production for builds
//   'domain'     - https://api.aiscriptcheck.org (what 1.0.1 and later use)
//   'workersdev' - https://ai-script-check.ryancepeda2.workers.dev (what 1.0.0 uses; the same server)
//   'local'      - http://localhost:8787 (the Worker from `npm run dev` in server/)
export const SERVER: ServerName = 'default';

export const SERVERS = {
  domain: 'https://api.aiscriptcheck.org',
  workersdev: 'https://ai-script-check.ryancepeda2.workers.dev',
  local: 'http://localhost:8787',
} as const;

export type ServerName = 'default' | keyof typeof SERVERS;

/** Returns the server address for a choice, falling back to the build's address for 'default'. */
export function serverUrl(name: ServerName, buildUrl: string | undefined): string {
  if (name !== 'default') return SERVERS[name];
  return buildUrl ?? SERVERS.local;
}
