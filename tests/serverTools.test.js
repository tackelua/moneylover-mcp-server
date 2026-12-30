import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

const originalToken = process.env.MONEYLOVER_TOKEN;
const originalDisable = process.env.MONEYLOVER_MCP_DISABLE_ENV_FILE;

describe('transfer_money MCP tool registration and schema', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.env.MONEYLOVER_MCP_DISABLE_ENV_FILE = '1';
    process.env.MONEYLOVER_TOKEN = 'test-token';
  });

  afterEach(() => {
    if (typeof originalToken === 'undefined') delete process.env.MONEYLOVER_TOKEN;
    else process.env.MONEYLOVER_TOKEN = originalToken;
    if (typeof originalDisable === 'undefined') delete process.env.MONEYLOVER_MCP_DISABLE_ENV_FILE;
    else process.env.MONEYLOVER_MCP_DISABLE_ENV_FILE = originalDisable;
  });

  async function setupToolClient(overrides = {}) {
    const mocks = {
      transferMoney: vi.fn(typeof overrides === 'function' ? overrides : overrides.transferMoney ?? (async () => ({}))),
      adjustBalance: vi.fn(overrides.adjustBalance ?? (async () => ({ adjusted: true }))),
      getSearchBalance: vi.fn(overrides.getSearchBalance ?? (async () => ({ total: 0 }))),
      getAllCategories: vi.fn(overrides.getAllCategories ?? (async () => [])),
      addTransaction: vi.fn(overrides.addTransaction ?? (async () => ({ _id: 'tx1' }))),
      searchTransactions: vi.fn(overrides.searchTransactions ?? (async () => []))
    };
    vi.doMock('../src/moneyloverClient.js', () => ({
      MoneyloverClient: class {
        constructor() {}
        transferMoney = mocks.transferMoney;
        adjustBalance = mocks.adjustBalance;
        getSearchBalance = mocks.getSearchBalance;
        getAllCategories = mocks.getAllCategories;
        addTransaction = mocks.addTransaction;
        searchTransactions = mocks.searchTransactions;
      },
      MoneyloverApiError: class extends Error {}
    }));
    vi.doMock('../src/tokenCache.js', () => ({
      readToken: vi.fn(),
      writeToken: vi.fn(),
      removeToken: vi.fn()
    }));

    const { createMoneyloverServer, SERVER_VERSION } = await import('../src/server.js');
    const server = createMoneyloverServer();
    const client = new Client({ name: 'test-client', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    return { client, server, SERVER_VERSION, ...mocks };
  }

  it('registers transfer_money and rejects invalid string/non-positive amounts at Zod schema level', async () => {
    const { client, server, transferMoney } = await setupToolClient(async () => ({ ids: ['tx1', 'tx2'] }));
    try {
      const { tools } = await client.listTools();
      expect(tools.some(t => t.name === 'transfer_money')).toBe(true);

      for (const bad of ['0', '0.00', '-5', '1e5', '1,000', 'abc', '   ']) {
        const res = await client.callTool({
          name: 'transfer_money',
          arguments: { fromWalletId: 'w1', toWalletId: 'w2', amount: bad, date: '2026-12-30' }
        });
        expect(res.isError).toBe(true);
        expect(res.content?.[0]?.text || '').toMatch(/Input validation error|positive/i);
      }
      expect(transferMoney).not.toHaveBeenCalled();
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('wraps array and primitive responses into valid MCP structuredContent objects', async () => {
    const { client, server } = await setupToolClient(async payload => {
      if (payload.note === 'array') return ['tx1', 'tx2'];
      if (payload.note === 'primitive') return true;
      return { ids: ['tx1', 'tx2'] };
    });

    try {
      const resArray = await client.callTool({
        name: 'transfer_money',
        arguments: { fromWalletId: 'w1', toWalletId: 'w2', amount: 1000, date: '2026-12-30', note: 'array' }
      });
      expect(resArray.isError).toBeFalsy();
      expect(resArray.structuredContent).toEqual({ transactions: ['tx1', 'tx2'] });

      const resPrim = await client.callTool({
        name: 'transfer_money',
        arguments: { fromWalletId: 'w1', toWalletId: 'w2', amount: '1000.5', date: '2026-12-30', note: 'primitive' }
      });
      expect(resPrim.isError).toBeFalsy();
      expect(resPrim.structuredContent).toEqual({ result: true });

      const resObj = await client.callTool({
        name: 'transfer_money',
        arguments: { fromWalletId: 'w1', toWalletId: 'w2', amount: 1000, date: '2026-12-30' }
      });
      expect(resObj.isError).toBeFalsy();
      expect(resObj.structuredContent).toEqual({ ids: ['tx1', 'tx2'] });
    } finally {
      await client.close();
      await server.close();
    }
  });

  it('exposes Phase 2 tools, dynamic package version, fixed add_category type doc, and category filtering', async () => {
    const { client, server, SERVER_VERSION, addTransaction, getSearchBalance, searchTransactions } = await setupToolClient({
      getAllCategories: async () => [
        { _id: 'c1', account: 'w1', metadata: 'IS_OTHER_EXPENSE' },
        { _id: 'c2', account: 'w2', metadata: 'IS_OTHER_EXPENSE' },
        { _id: 'c3', account: 'w1', metadata: 'food' }
      ],
      getSearchBalance: async () => [100, -50]
    });

    try {
      expect(SERVER_VERSION).toBe('0.1.0');
      expect(client.getServerVersion()?.version).toBe('0.1.0');

      const { tools } = await client.listTools();
      const byName = Object.fromEntries(tools.map(t => [t.name, t]));
      expect(byName.adjust_balance).toBeDefined();
      expect(byName.get_search_balance).toBeDefined();
      expect(byName.add_category.inputSchema.properties.type.description).toBe('1 = income, 2 = expense');

      const filtered = await client.callTool({
        name: 'get_all_categories',
        arguments: { walletId: 'w1', metadata: 'IS_OTHER_EXPENSE' }
      });
      expect(filtered.structuredContent).toEqual({
        categories: [{ _id: 'c1', account: 'w1', metadata: 'IS_OTHER_EXPENSE' }],
        total: 1,
        returned: 1
      });

      const badDate = await client.callTool({
        name: 'add_transaction',
        arguments: { walletId: 'w1', categoryId: 'c1', amount: 100, date: '2026-12-30-extra' }
      });
      expect(badDate.isError).toBe(true);
      expect(addTransaction).not.toHaveBeenCalled();

      const balRes = await client.callTool({
        name: 'get_search_balance',
        arguments: { filters: { accounts: ['w1'] } }
      });
      expect(balRes.isError).toBeFalsy();
      expect(balRes.structuredContent).toEqual({ balances: [100, -50] });
      expect(getSearchBalance).toHaveBeenCalledWith({ accounts: ['w1'] });

      const adjRes = await client.callTool({
        name: 'adjust_balance',
        arguments: { walletId: 'w1', targetBalance: 500000 }
      });
      expect(adjRes.isError).toBeFalsy();
      expect(adjRes.structuredContent).toEqual({ adjusted: true });

      await client.callTool({
        name: 'search_transactions',
        arguments: { filters: { limit: 999999 } }
      });
      await client.callTool({
        name: 'search_transactions',
        arguments: { limit: 50, filters: { limit: 1 } }
      });
      expect(searchTransactions).toHaveBeenNthCalledWith(1, { limit: 200 });
      expect(searchTransactions).toHaveBeenNthCalledWith(2, { limit: 50 });
    } finally {
      await client.close();
      await server.close();
    }
  });
});
