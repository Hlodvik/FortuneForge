import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const queues = new Map();
const blank = () => ({ schemaVersion: 1, accounts: {}, operations: {}, walletReceipts: {} });
const plainObject = value => value && typeof value === 'object' && !Array.isArray(value);

/** JSON transactions serialize in process; an exclusive lock also rejects concurrent writers. */
export class FileStore {
  constructor(path) { this.path = resolve(path); }

  transaction(callback) {
    const previous = queues.get(this.path) ?? Promise.resolve();
    const current = previous.catch(() => {}).then(() => this.#run(callback));
    queues.set(this.path, current);
    return current.finally(() => { if (queues.get(this.path) === current) queues.delete(this.path); });
  }

  async #lock() {
    const lockPath = `${this.path}.lock`;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const handle = await open(lockPath, 'wx', 0o600);
        await handle.writeFile(JSON.stringify({ pid: process.pid }));
        return { handle, lockPath };
      } catch (error) {
        if (error.code !== 'EEXIST' || attempt > 0) throw error;
        let owner;
        try { owner = JSON.parse(await readFile(lockPath, 'utf8')); } catch { throw new Error('The game store is locked.'); }
        if (!Number.isSafeInteger(owner.pid) || owner.pid < 1) throw new Error('The game store lock is invalid.');
        try { process.kill(owner.pid, 0); throw new Error('Another game process owns this store.'); }
        catch (error) { if (error.code !== 'ESRCH') throw error; }
        await unlink(lockPath);
      }
    }
    throw new Error('The game store is locked.');
  }

  async #run(callback) {
    await mkdir(dirname(this.path), { recursive: true });
    const lock = await this.#lock();
    let temporary;
    try {
      let document;
      try { document = JSON.parse(await readFile(this.path, 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') document = blank(); else throw error; }
      if (document.schemaVersion !== 1 || !plainObject(document.accounts) || !plainObject(document.operations)
        || !plainObject(document.walletReceipts)) throw new Error('The game store schema is invalid; refusing to reset it.');
      const result = await callback(document);
      temporary = `${this.path}.tmp-${randomUUID()}`;
      const handle = await open(temporary, 'wx', 0o600);
      try { await handle.writeFile(JSON.stringify(document)); await handle.sync(); } finally { await handle.close(); }
      await rename(temporary, this.path);
      temporary = undefined;
      // Windows does not support opening every directory for fsync.
      let directory;
      try { directory = await open(dirname(this.path), 'r'); await directory.sync(); }
      catch (error) { if (!['EPERM', 'EISDIR', 'EINVAL', 'EACCES'].includes(error.code)) throw error; }
      finally { await directory?.close(); }
      return structuredClone(result);
    } finally {
      if (temporary) await unlink(temporary).catch(() => {});
      await lock.handle.close();
      await unlink(lock.lockPath);
    }
  }
}

/** Same transactional boundary as FileStore; useful for isolated automated unit tests. */
export class MemoryStore {
  constructor(document = blank()) { this.document = structuredClone(document); this.queue = Promise.resolve(); }
  transaction(callback) {
    const current = this.queue.catch(() => {}).then(async () => {
      const draft = structuredClone(this.document);
      const result = await callback(draft);
      this.document = draft;
      return structuredClone(result);
    });
    this.queue = current;
    return current;
  }
}
