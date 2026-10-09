import { ApiError } from './api-client.js';
export function isWriteRejection(error: unknown): boolean { return error instanceof ApiError && [400, 401, 403, 404, 409, 422].includes(error.status); }
export const UNCONFIRMED_WRITE_MESSAGE = '保存结果尚未确认，请点击“核对并重试”继续；原操作已保留。';
export class WriteRecovery<Request> {
  private state: { busy: boolean; pending: Request | undefined } = { busy: false, pending: undefined };
  private listeners = new Set<() => void>();
  snapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private update(busy: boolean, pending: Request | undefined) {
    this.state = { busy, pending }; for (const listener of this.listeners) listener();
  }
  async run<Result>(operation: Request, send: (request: Request) => Promise<Result>): Promise<Result> {
    if (this.state.busy) throw new Error('上次操作仍在处理，请稍候。');
    const request = this.state.pending ?? structuredClone(operation);
    this.update(true, request);
    try { const result = await send(request); this.update(false, undefined); return result; }
    catch (error) {
      // Only explicit application rejections confirm that this attempt did not commit.
      const rejected = isWriteRejection(error);
      this.update(false, rejected ? undefined : request); throw error;
    }
  }
}
const writes = new Map<string, WriteRecovery<unknown>>();
// Memory survives navigation/remounts within this tab; nothing is retried automatically.
export function writeRecoveryFor<Request>(key: string): WriteRecovery<Request> {
  if (!writes.has(key)) writes.set(key, new WriteRecovery());
  return writes.get(key)! as WriteRecovery<Request>;
}
