import { app, BrowserWindow } from 'electron';
import path from 'node:path';

import { createSystemHealthRequest, systemHealthResponseSchema } from '@narrativeos/contracts';
import { createConsoleLogger } from '@narrativeos/diagnostics';
import { randomUUID } from 'node:crypto';

import { registerDesktopIpc } from './ipc';
import { startKernel, type KernelRuntime } from './kernel-runtime';
import { installSecurityPolicies } from './security';

const logger = createConsoleLogger('desktop-main');
let disposeIpc: (() => void) | undefined;
let kernelRuntime: KernelRuntime | undefined;

void app
  .whenReady()
  .then(async () => {
    installSecurityPolicies(logger);
    kernelRuntime = startKernel(logger, path.join(app.getPath('userData'), 'workspace'));
    disposeIpc = registerDesktopIpc(kernelRuntime.client, logger);

    if (process.env.NARRATIVEOS_SMOKE_TEST === '1') {
      await runSmokeTest(kernelRuntime);
      shutdown();
      app.quit();
      return;
    }

    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  })
  .catch(() => {
    logger.error('desktop.startup-failed');
    shutdown();
    app.exit(1);
  });

app.on('before-quit', shutdown);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

function createWindow(): void {
  const window = new BrowserWindow({
    backgroundColor: '#0b0e14',
    height: 800,
    minHeight: 640,
    minWidth: 960,
    show: false,
    title: 'NarrativeOS',
    ...(process.platform === 'darwin'
      ? {
          titleBarStyle: 'hiddenInset' as const,
          trafficLightPosition: { x: 14, y: 13 },
        }
      : {}),
    webPreferences: {
      allowRunningInsecureContent: false,
      contextIsolation: true,
      devTools: !app.isPackaged,
      nodeIntegration: false,
      preload: path.join(__dirname, 'preload.js'),
      sandbox: true,
      webSecurity: true,
    },
    width: 1280,
  });

  window.once('ready-to-show', () => window.show());

  const loadPromise = MAIN_WINDOW_VITE_DEV_SERVER_URL
    ? window.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL)
    : window.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));

  void loadPromise.catch(() => logger.error('desktop.renderer-load-failed'));
}

async function runSmokeTest(runtime: KernelRuntime): Promise<void> {
  const response = systemHealthResponseSchema.parse(
    await runtime.client.request(createSystemHealthRequest(randomUUID())),
  );

  if (!response.ok) {
    throw new Error(response.error.code);
  }

  logger.info('smoke.ready', {
    protocolVersion: response.result.protocolVersion,
    status: response.result.status,
  });
}

function shutdown(): void {
  disposeIpc?.();
  disposeIpc = undefined;
  kernelRuntime?.stop();
  kernelRuntime = undefined;
}
