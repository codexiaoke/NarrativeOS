import type { ApplicationConfig } from '@narrativeos/contracts/configuration';
export interface ConfigurationSnapshot { config: ApplicationConfig; revision: string }
export interface ConfigurationStore {
  read(): Promise<ConfigurationSnapshot>;
  replace(expectedRevision: string, value: ApplicationConfig): Promise<ConfigurationSnapshot>;
}
