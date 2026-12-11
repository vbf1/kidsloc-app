import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkPasswordExposure, PasswordExposureCheckError } from '../lib/password-exposure-check';

const passwordHash = '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('checkPasswordExposure', () => {
  it('sends only the five-character SHA-1 prefix and blocks a known exposed password', async () => {
    const digest = vi.fn().mockResolvedValue(
      Uint8Array.from(passwordHash.match(/../g)!.map((byte) => Number.parseInt(byte, 16))).buffer,
    );
    vi.stubGlobal('crypto', { subtle: { digest } });
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => '1E4C9B93F3F0682250B6CF8331B7EE68FD8:3861493\\r\\n',
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(checkPasswordExposure('password')).resolves.toEqual({
      compromised: true,
      occurrences: 3861493,
    });

    expect(digest).toHaveBeenCalledTimes(1);
    expect(digest.mock.calls[0][0]).toBe('SHA-1');
    expect(Array.from(digest.mock.calls[0][1] as Uint8Array)).toEqual(
      Array.from(new TextEncoder().encode('password')),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.pwnedpasswords.com/range/5BAA6',
      expect.objectContaining({
        headers: { 'Add-Padding': 'true' },
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
      }),
    );
    const requestedUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(requestedUrl.pathname).toBe('/range/5BAA6');
    expect(requestedUrl.pathname).not.toContain(passwordHash);
  });

  it('allows a password absent from the returned hash range', async () => {
    const digest = vi.fn().mockResolvedValue(
      Uint8Array.from(passwordHash.match(/../g)!.map((byte) => Number.parseInt(byte, 16))).buffer,
    );
    vi.stubGlobal('crypto', { subtle: { digest } });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      text: async () => 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA:1\\r\\n',
    }));

    await expect(checkPasswordExposure('password')).resolves.toEqual({
      compromised: false,
      occurrences: 0,
    });
  });

  it('fails closed when the breach-check service is unavailable', async () => {
    const digest = vi.fn().mockResolvedValue(
      Uint8Array.from(passwordHash.match(/../g)!.map((byte) => Number.parseInt(byte, 16))).buffer,
    );
    vi.stubGlobal('crypto', { subtle: { digest } });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network unavailable')));

    await expect(checkPasswordExposure('password')).rejects.toBeInstanceOf(
      PasswordExposureCheckError,
    );
  });
});
