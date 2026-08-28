import { app, session, shell } from 'electron';

import type { Logger } from '@narrativeos/diagnostics';

import { isAllowedExternalUrl } from './external-url-policy';
import { isTrustedRendererNavigation } from './renderer-navigation-policy';

export function installSecurityPolicies(logger: Logger, rendererEntryUrl: string): void {
  session.defaultSession.setPermissionCheckHandler(
    (webContents, permission, requestingOrigin, details) =>
      webContents !== null &&
      isAllowedRendererPermission(
        permission,
        details.requestingUrl ?? requestingOrigin,
        rendererEntryUrl,
      ),
  );
  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback, details) => {
      const granted = isAllowedRendererPermission(
        permission,
        details.requestingUrl,
        rendererEntryUrl,
      );
      if (!granted) logger.warn('desktop.permission-denied', { permission });
      callback(granted);
    },
  );

  app.on('web-contents-created', (_event, webContents) => {
    webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedExternalUrl(url)) {
        void shell.openExternal(url).catch(() => {
          logger.warn('desktop.external-url-open-failed', { urlOrigin: safeOrigin(url) });
        });
        return { action: 'deny' };
      }
      logger.warn('desktop.window-open-denied', { urlOrigin: safeOrigin(url) });
      return { action: 'deny' };
    });

    webContents.on('will-navigate', (event, url) => {
      if (isTrustedRendererNavigation(url, rendererEntryUrl)) {
        return;
      }

      event.preventDefault();
      logger.warn('desktop.navigation-denied', { urlOrigin: safeOrigin(url) });
    });
  });
}

/** Allow only the non-sensitive clipboard write used by official DSH message actions. */
export function isAllowedRendererPermission(
  permission: string,
  requestingUrl: string,
  rendererEntryUrl: string,
): boolean {
  return (
    permission === 'clipboard-sanitized-write' &&
    isTrustedRendererNavigation(requestingUrl, rendererEntryUrl)
  );
}

function safeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return 'invalid-url';
  }
}
