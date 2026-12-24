import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { constants } from 'node:fs';
import { link, mkdir, open, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { Type } from '@narrativeos/contracts/common';
import { readPrivateJson } from './runtime.js';

const AccountSchema = Type.Object({
  schemaVersion: Type.Literal(1),
  username: Type.Literal('admin'),
  salt: Type.String({ minLength: 22, maxLength: 64 }),
  passwordHash: Type.String({ minLength: 43, maxLength: 128 }),
}, { additionalProperties: false });

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key)));
}

export function createAccountStore(path: string) {
  async function read() {
    try { return await readPrivateJson(path, AccountSchema); }
    catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw error; }
  }
  return {
    async configured() { return !!await read(); },
    async create(password: string) {
      if (await read()) return false;
      const salt = randomBytes(16);
      const passwordHash = await derive(password, salt);
      await mkdir(dirname(path), { recursive: true, mode: 0o700 });
      const temporary = `${path}.${randomUUID()}.tmp`;
      try {
        const handle = await open(temporary, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        try {
          await handle.writeFile(JSON.stringify({ schemaVersion: 1, username: 'admin', salt: salt.toString('base64url'), passwordHash: passwordHash.toString('base64url') }) + '\n');
          await handle.sync();
        } finally { await handle.close(); }
        try { await link(temporary, path); }
        catch (error) { if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false; throw error; }
      } finally { await rm(temporary, { force: true }); }
      return true;
    },
    async verify(username: string, password: string) {
      const account = await read();
      if (!account || username !== account.username) return false;
      const actual = await derive(password, Buffer.from(account.salt, 'base64url'));
      const expected = Buffer.from(account.passwordHash, 'base64url');
      return actual.length === expected.length && timingSafeEqual(actual, expected);
    },
  };
}
export type AccountStore = ReturnType<typeof createAccountStore>;
