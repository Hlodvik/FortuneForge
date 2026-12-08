import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const clone = value => structuredClone(value);
const minor = value => Number.isSafeInteger(value) && value >= 0;
const failure = (code, message) => Object.assign(new Error(message), { code });

/** Generic isolated infrastructure. The game service owns all round and payout decisions. */
export async function createLocalPlatform({ filePath, namespace, initialAccounts = {} }) {
  if (!path.isAbsolute(filePath) || !namespace) throw new TypeError('Absolute storage and a namespace are required.');
  await mkdir(path.dirname(filePath), { recursive: true });
  let database;
  let missing = false;
  try { database = JSON.parse(await readFile(filePath, 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    missing = true;
    database = { formatVersion: 1, accounts: {} };
  }
  if (database.formatVersion !== 1 || !database.accounts || typeof database.accounts !== 'object')
    throw new Error('Local account storage is invalid; existing funds will not be reset.');
  let changed = missing;
  for (const [accountId, account] of Object.entries(initialAccounts)) {
    if (!minor(account.balanceMinor) || !/^[A-Z]{3}$/.test(account.currency)) throw new TypeError('Invalid isolated account.');
    if (!Object.hasOwn(database.accounts, accountId)) {
      database.accounts[accountId] = { balanceMinor: account.balanceMinor, currency: account.currency, operations: {}, rounds: {} };
      changed = true;
    }
  }
  for (const account of Object.values(database.accounts)) {
    if (!minor(account.balanceMinor) || !/^[A-Z]{3}$/.test(account.currency) || !account.operations || !account.rounds)
      throw new Error('Invalid stored isolated account.');
  }
  async function persist(next) {
    const temporary = `${filePath}.${randomBytes(8).toString('hex')}.pending`;
    await writeFile(temporary, `${JSON.stringify(next)}\n`, { flag: 'wx', flush: true });
    await rename(temporary, filePath);
    database = next;
  }
  if (changed) await persist(database);
  let writeTail = Promise.resolve();
  const locks = new Map();
  function mutate(operation) {
    const current = writeTail.then(async () => {
      const next = clone(database);
      const result = operation(next);
      await persist(next);
      return result;
    });
    writeTail = current.catch(() => {});
    return current;
  }
  function accountFrom(data, accountId) {
    if (typeof accountId !== 'string' || !Object.hasOwn(data.accounts, accountId))
      throw failure('unknown-account', 'The isolated account does not exist.');
    return data.accounts[accountId];
  }
  const store = Object.freeze({
    async withLock(accountId, operation) {
      const previous = locks.get(accountId) ?? Promise.resolve();
      const current = previous.catch(() => {}).then(operation);
      locks.set(accountId, current);
      try { return await current; }
      finally { if (locks.get(accountId) === current) locks.delete(accountId); }
    },
    async read(accountId) {
      await writeTail;
      return clone(accountFrom(database, accountId).rounds[namespace] ?? null);
    },
    write(accountId, state) {
      return mutate(next => { accountFrom(next, accountId).rounds[namespace] = clone(state); });
    },
  });
  const wallet = Object.freeze({
    async getBalance(accountId) {
      await writeTail;
      return accountFrom(database, accountId).balanceMinor;
    },
    settle({ accountId, operationId, wagerMinor, winMinor, currency }) {
      if (typeof operationId !== 'string' || !operationId || !minor(wagerMinor) || !minor(winMinor))
        throw failure('invalid-settlement', 'Invalid wallet settlement.');
      return mutate(next => {
        const account = accountFrom(next, accountId);
        if (currency !== account.currency) throw failure('currency-mismatch', 'The settlement currency differs.');
        const previous = account.operations[operationId];
        if (previous) {
          if (previous.wagerMinor !== wagerMinor || previous.winMinor !== winMinor || previous.currency !== currency)
            throw failure('wallet-operation-conflict', 'The wallet operation was reused with different values.');
          return { balanceMinor: previous.balanceMinor };
        }
        if (account.balanceMinor < wagerMinor) throw failure('insufficient-funds', 'Insufficient balance.');
        const balanceMinor = account.balanceMinor - wagerMinor + winMinor;
        if (!minor(balanceMinor)) throw failure('invalid-settlement', 'Wallet balance exceeds the supported range.');
        account.balanceMinor = balanceMinor;
        account.operations[operationId] = { wagerMinor, winMinor, currency, balanceMinor };
        return { balanceMinor };
      });
    },
  });
  return Object.freeze({ store, wallet, flush: () => writeTail });
}
