export interface AccountStore {
  configured(): Promise<boolean>;
  create(password: string): Promise<boolean>;
  verify(username: string, password: string): Promise<boolean>;
}
