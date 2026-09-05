import { FuseV1Options, FuseVersion } from '@electron/fuses';
import { MakerZIP } from '@electron-forge/maker-zip';
import { AutoUnpackNativesPlugin } from '@electron-forge/plugin-auto-unpack-natives';
import { FusesPlugin } from '@electron-forge/plugin-fuses';
import { VitePlugin } from '@electron-forge/plugin-vite';
import type { ForgeConfig } from '@electron-forge/shared-types';

const macOsSigningIdentity = process.env.NARRATIVEOS_MACOS_SIGN_IDENTITY?.trim();
const macOsSigning =
  process.platform !== 'darwin'
    ? {}
    : {
        osxSign:
          macOsSigningIdentity === undefined || macOsSigningIdentity === ''
            ? {
                identity: '-',
                identityValidation: false,
                optionsForFile: () => ({ hardenedRuntime: false, timestamp: 'none' }),
              }
            : { identity: macOsSigningIdentity },
      };

const config: ForgeConfig = {
  makers: [new MakerZIP({}, ['darwin', 'linux', 'win32'])],
  packagerConfig: {
    appBundleId: 'com.narrativeos.desktop',
    appCategoryType: 'public.app-category.productivity',
    asar: true,
    extraResource: ['../../resources/dsh', '../../resources/search'],
    executableName: 'NarrativeOS',
    name: 'NarrativeOS',
    ...macOsSigning,
    ...(process.env.NARRATIVEOS_ELECTRON_ZIP_DIR === undefined
      ? {}
      : { electronZipDir: process.env.NARRATIVEOS_ELECTRON_ZIP_DIR }),
  },
  plugins: [
    new AutoUnpackNativesPlugin({}),
    new VitePlugin({
      build: [
        {
          config: 'vite.main.config.mts',
          entry: 'src/main/main.ts',
          target: 'main',
        },
        {
          config: 'vite.preload.config.mts',
          entry: 'src/preload/preload.ts',
          target: 'preload',
        },
        {
          config: 'vite.kernel.config.mts',
          entry: '../kernel/src/kernel.ts',
          target: 'main',
        },
      ],
      concurrent: 2,
      renderer: [
        {
          config: 'vite.renderer.config.mts',
          name: 'main_window',
        },
      ],
    }),
    new FusesPlugin({
      version: FuseVersion.V1,
      [FuseV1Options.RunAsNode]: false,
      [FuseV1Options.EnableCookieEncryption]: true,
      [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
      [FuseV1Options.EnableNodeCliInspectArguments]: false,
      [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
      [FuseV1Options.OnlyLoadAppFromAsar]: true,
    }),
  ],
};

export default config;
