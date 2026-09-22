export interface System {
  newRef(prefix: string): string;
  now(): string;
  fingerprint(value: unknown): string;
}
