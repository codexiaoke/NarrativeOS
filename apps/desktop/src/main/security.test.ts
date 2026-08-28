import type { Logger } from '@narrativeos/diagnostics';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { installSecurityPolicies, isAllowedRendererPermission } from './security';

type PermissionCheckHandler = (
  webContents: object | null,
  permission: string,
  requestingOrigin: string,
  details: { readonly requestingUrl?: string | undefined },
) => boolean;

type PermissionRequestHandler = (
  webContents: object,
  permission: string,
  callback: (granted: boolean) => void,
  details: { readonly requestingUrl: string },
) => void;

const electron = vi.hoisted(() => ({
  checkHandler: undefined as PermissionCheckHandler | undefined,
  requestHandler: undefined as PermissionRequestHandler | undefined,
}));

vi.mock('electron', () => ({
  app: { on: vi.fn() },
  session: {
    defaultSession: {
      setPermissionCheckHandler: vi.fn((handler: PermissionCheckHandler) => {
        electron.checkHandler = handler;
      }),
      setPermissionRequestHandler: vi.fn((handler: PermissionRequestHandler) => {
        electron.requestHandler = handler;
      }),
    },
  },
  shell: { openExternal: vi.fn() },
}));

const logger: Logger = {
  error: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
};

beforeEach(() => {
  electron.checkHandler = undefined;
  electron.requestHandler = undefined;
  vi.clearAllMocks();
});

describe('desktop security permissions', () => {
  it('allows sanitized clipboard writes only from the configured renderer', () => {
    const rendererEntryUrl = 'http://localhost:43123/';

    expect(
      isAllowedRendererPermission(
        'clipboard-sanitized-write',
        'http://localhost:43123/story',
        rendererEntryUrl,
      ),
    ).toBe(true);
    expect(
      isAllowedRendererPermission(
        'clipboard-sanitized-write',
        'https://untrusted.example/',
        rendererEntryUrl,
      ),
    ).toBe(false);
    expect(isAllowedRendererPermission('clipboard-read', rendererEntryUrl, rendererEntryUrl)).toBe(
      false,
    );
  });

  it('wires the allowlist into both Electron permission handlers', () => {
    const rendererEntryUrl = 'http://localhost:43123/';
    installSecurityPolicies(logger, rendererEntryUrl);

    expect(
      electron.checkHandler?.({}, 'clipboard-sanitized-write', rendererEntryUrl, {
        requestingUrl: rendererEntryUrl,
      }),
    ).toBe(true);
    expect(
      electron.checkHandler?.({}, 'geolocation', rendererEntryUrl, {
        requestingUrl: rendererEntryUrl,
      }),
    ).toBe(false);

    const allowed = vi.fn();
    electron.requestHandler?.({}, 'clipboard-sanitized-write', allowed, {
      requestingUrl: rendererEntryUrl,
    });
    expect(allowed).toHaveBeenCalledWith(true);

    const denied = vi.fn();
    electron.requestHandler?.({}, 'clipboard-read', denied, { requestingUrl: rendererEntryUrl });
    expect(denied).toHaveBeenCalledWith(false);
    expect(logger.warn).toHaveBeenCalledWith('desktop.permission-denied', {
      permission: 'clipboard-read',
    });
  });
});
