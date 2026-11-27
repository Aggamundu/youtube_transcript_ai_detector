import { describe, expect, it } from 'vitest';
import { SERVER, SERVERS, serverUrl } from '../utils/server';

describe('server choice', () => {
  it('is left on the default, so a release uses the build address', () => {
    // If this fails, set SERVER back to 'default' in utils/server.ts before building a release.
    expect(SERVER).toBe('default');
  });

  it('uses the build address for default and the named address otherwise', () => {
    expect(serverUrl('default', 'https://example.test')).toBe('https://example.test');
    expect(serverUrl('default', undefined)).toBe(SERVERS.local);
    expect(serverUrl('workersdev', 'https://example.test')).toBe(SERVERS.workersdev);
    expect(serverUrl('domain', undefined)).toBe(SERVERS.domain);
  });
});
