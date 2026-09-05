import { ipcMain, shell } from 'electron';
import { WEB_ACCESS_CHANNELS, webAccessSettingsSchema } from '@narrativeos/contracts';
import { isTrustedRendererNavigation } from './renderer-navigation-policy';
import type { LocalWebService } from './local-web-service';

export function registerWebAccessIpc(service: LocalWebService, rendererEntry: string) {
  const actions = {
    [WEB_ACCESS_CHANNELS.status]: () => service.getStatus(),
    [WEB_ACCESS_CHANNELS.settings]: (input: unknown) =>
      service.setSettings(webAccessSettingsSchema.parse(input)),
    [WEB_ACCESS_CHANNELS.test]: () => service.testConnection(),
    [WEB_ACCESS_CHANNELS.sources]: async () => {
      const failure = await shell.openPath(service.sourcesPath);
      if (failure) throw new Error('无法打开内置搜索源码目录。');
    },
  };
  for (const [channel, action] of Object.entries(actions))
    ipcMain.handle(channel, (event, input: unknown) => {
      if (
        !event.senderFrame ||
        event.senderFrame !== event.sender.mainFrame ||
        !isTrustedRendererNavigation(event.senderFrame.url, rendererEntry)
      )
        throw new Error('不可信的设置请求。');
      return action(input);
    });
  return () => {
    for (const channel of Object.keys(actions)) ipcMain.removeHandler(channel);
  };
}
