import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MoneyloverClient, MoneyloverApiError } from '../src/moneyloverClient.js';

const { Response } = globalThis;

if (typeof Response === 'undefined') {
  throw new Error('Fetch Response implementation is required for these tests.');
}

const originalFetch = global.fetch;

describe('MoneyloverClient', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    global.fetch = vi.fn();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  it('retrieves a token via getToken', async () => {
    const firstResponse = new Response(
      JSON.stringify({
        data: {
          request_token: 'req-token',
          login_url: 'https://web.moneylover.me/login?client=abc123'
        },
        error: 0
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

    const secondResponse = new Response(
      JSON.stringify({ access_token: 'jwt-token' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

    global.fetch
      .mockResolvedValueOnce(firstResponse)
      .mockResolvedValueOnce(secondResponse);

    const token = await MoneyloverClient.getToken('user@example.com', 'password');

    expect(token).toBe('jwt-token');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(global.fetch.mock.calls[1][0]).toBe('https://oauth.moneylover.me/token');
  });

  it('throws when API returns an error payload', async () => {
    const response = new Response(
      JSON.stringify({ error: 1, msg: 'user_unauthenticated' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );

    global.fetch.mockResolvedValueOnce(response);

    const client = new MoneyloverClient('token-123');
    await expect(client.getUserInfo()).rejects.toBeInstanceOf(MoneyloverApiError);
  });

  it('sends auth headers when calling protected endpoints', async () => {
    global.fetch.mockImplementation(async (_url, options) => {
      expect(options).toBeDefined();
      expect(options.method).toBe('POST');
      expect(options.headers.get('Authorization')).toBe('AuthJWT secure-token');
      return new Response(
        JSON.stringify({ error: 0, data: { email: 'user@example.com' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });

    const client = new MoneyloverClient('secure-token');
    const data = await client.getUserInfo();

    expect(data).toEqual({ email: 'user@example.com' });
  });

  describe('read endpoints', () => {
    const jsonOk = data =>
      new Response(JSON.stringify({ error: 0, data }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });

    const captureCall = () => {
      const calls = [];
      global.fetch.mockImplementation(async (url, options) => {
        calls.push({ url, options });
        return jsonOk(calls.length);
      });
      return calls;
    };

    it('hits /user/account for device list', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getUserAccount();
      expect(calls[0].url).toBe('https://web.moneylover.me/api/user/account');
      expect(calls[0].options.method).toBe('POST');
    });

    it('hits /user/get-profile', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getUserProfile();
      expect(calls[0].url).toBe('https://web.moneylover.me/api/user/get-profile');
    });

    it('posts walletId JSON to /wallet/balance', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getWalletBalance('wid-1');
      expect(calls[0].url).toBe('https://web.moneylover.me/api/wallet/balance');
      expect(calls[0].options.headers.get('Content-Type')).toBe('application/json');
      expect(JSON.parse(calls[0].options.body)).toEqual({ walletId: 'wid-1' });
    });

    it('rejects wallet balance without walletId', async () => {
      captureCall();
      await expect(new MoneyloverClient('t').getWalletBalance('')).rejects.toThrow(/walletId/);
    });

    it('hits /wallet/share/list and /wallet/awaiting-shared', async () => {
      const calls = captureCall();
      const client = new MoneyloverClient('t');
      await client.getSharedWallets();
      await client.getAwaitingSharedWallets();
      expect(calls.map(c => c.url)).toEqual([
        'https://web.moneylover.me/api/wallet/share/list',
        'https://web.moneylover.me/api/wallet/awaiting-shared'
      ]);
    });

    it('sends form-encoded walletId to /category/list', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getCategories('wid-1');
      expect(calls[0].url).toBe('https://web.moneylover.me/api/category/list');
      expect(calls[0].options.headers.get('Content-Type')).toBe('application/x-www-form-urlencoded');
      expect(calls[0].options.body).toBe('walletId=wid-1');
    });

    it('hits /category/list-all', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getAllCategories();
      expect(calls[0].url).toBe('https://web.moneylover.me/api/category/list-all');
    });

    it('posts empty body to /transaction/config-search', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getTransactionSearchConfig();
      expect(calls[0].url).toBe('https://web.moneylover.me/api/transaction/config-search');
      expect(JSON.parse(calls[0].options.body)).toEqual({});
    });

    it('forwards arbitrary filters to /transaction/search', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').searchTransactions({ walletId: 'wid', amountGT: 1000 });
      expect(calls[0].url).toBe('https://web.moneylover.me/api/transaction/search');
      expect(JSON.parse(calls[0].options.body)).toEqual({ walletId: 'wid', amountGT: 1000 });
    });

    it('hits /transaction/debts', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getDebtTransactions();
      expect(calls[0].url).toBe('https://web.moneylover.me/api/transaction/debts');
    });

    it('wraps single id into array for /transaction/related', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getRelatedTransactions('txn-1');
      expect(JSON.parse(calls[0].options.body)).toEqual({ ids: ['txn-1'] });
    });

    it('accepts an array of ids for /transaction/related', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getRelatedTransactions(['a', 'b']);
      expect(JSON.parse(calls[0].options.body)).toEqual({ ids: ['a', 'b'] });
    });

    it('rejects empty id list for /transaction/related', async () => {
      captureCall();
      await expect(new MoneyloverClient('t').getRelatedTransactions([])).rejects.toThrow(/ids/);
    });

    it('sends categoryID to /transaction/related-by-category', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getRelatedTransactionsByCategory('cat-1');
      expect(calls[0].url).toBe('https://web.moneylover.me/api/transaction/related-by-category');
      expect(JSON.parse(calls[0].options.body)).toEqual({ categoryID: 'cat-1' });
    });

    it('sends walletId to /transaction/related-by-wallet', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getRelatedTransactionsByWallet('wid');
      expect(calls[0].url).toBe('https://web.moneylover.me/api/transaction/related-by-wallet');
      expect(JSON.parse(calls[0].options.body)).toEqual({ walletId: 'wid' });
    });



    it('interpolates walletId into /event/list/{walletId}', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getEvents('wid-e');
      expect(calls[0].url).toBe('https://web.moneylover.me/api/event/list/wid-e');
    });

    it('interpolates walletId into /debt/list/{walletId}', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getDebts('wid-d');
      expect(calls[0].url).toBe('https://web.moneylover.me/api/debt/list/wid-d');
    });

    it('defaults icon pack to "default"', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getIcons();
      expect(calls[0].url).toBe('https://web.moneylover.me/api/icon/data');
      expect(JSON.parse(calls[0].options.body)).toEqual({ pack: 'default' });
    });

    it('forwards custom icon pack', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getIcons('holiday');
      expect(JSON.parse(calls[0].options.body)).toEqual({ pack: 'holiday' });
    });

    it('hits /linked/provider', async () => {
      const calls = captureCall();
      await new MoneyloverClient('t').getLinkedProviders();
      expect(calls[0].url).toBe('https://web.moneylover.me/api/linked/provider');
    });

    it('issues GET requests for /other/currency, /other/exchanger, /other/config', async () => {
      const calls = [];
      global.fetch.mockImplementation(async (url, options) => {
        calls.push({ url, options });
        return new Response(JSON.stringify({ hello: 'world' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      });

      const client = new MoneyloverClient('t');
      await client.getCurrencies();
      await client.getExchangeRates();
      await client.getOtherConfig();

      expect(calls.map(c => c.options.method)).toEqual(['GET', 'GET', 'GET']);
      expect(calls.map(c => c.url)).toEqual([
        'https://web.moneylover.me/api/other/currency',
        'https://web.moneylover.me/api/other/exchanger',
        'https://web.moneylover.me/api/other/config'
      ]);
      for (const { options } of calls) {
        expect(options.headers.get('Authorization')).toBe('AuthJWT t');
        expect(options.body).toBeUndefined();
      }
    });

    it('returns raw body for GET endpoints (no error/data unwrapping)', async () => {
      global.fetch.mockResolvedValueOnce(
        new Response(JSON.stringify({ rates: { EUR: 0.9 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );
      const data = await new MoneyloverClient('t').getExchangeRates();
      expect(data).toEqual({ rates: { EUR: 0.9 } });
    });

    it('throws MoneyloverApiError when a read endpoint returns error != 0', async () => {
      global.fetch.mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 1, msg: 'user_unauthenticated' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      );
      await expect(new MoneyloverClient('t').getUserAccount()).rejects.toBeInstanceOf(MoneyloverApiError);
    });
  });

  describe('mutation endpoints', () => {
    const ok = data =>
      new Response(JSON.stringify({ error: 0, msg: 'success', data }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });

    const allCatsOk = cats =>
      new Response(JSON.stringify({ error: 0, data: cats }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });

    it('addTransaction resolves global category and sends full payload to /transaction/add', async () => {
      // getAllCategories: cat-g1 is already global
      global.fetch.mockResolvedValueOnce(allCatsOk([{ _id: 'cat-g1', account: 'w1', name: 'Food', metadata: 'food0' }]));
      global.fetch.mockResolvedValueOnce(ok({ _id: 'new-txn' }));

      const data = await new MoneyloverClient('t').addTransaction({
        walletId: 'w1', categoryId: 'cat-g1', amount: '5000', date: '2026-04-18', note: 'test'
      });
      expect(data).toEqual({ _id: 'new-txn' });
      expect(global.fetch).toHaveBeenCalledTimes(2);
      const body = JSON.parse(global.fetch.mock.calls[1][1].body);
      expect(body.account).toBe('w1');
      expect(body.category).toBe('cat-g1');
      expect(body.amount).toBe('5000');
      expect(body.displayDate).toBe('2026-04-18');
      expect(body.note).toBe('test');
    });

    it('addTransaction resolves wallet-specific category to global ID', async () => {
      // getAllCategories: only global ID present
      global.fetch.mockResolvedValueOnce(allCatsOk([{ _id: 'cat-g1', account: 'w1', name: 'Food', metadata: 'food0' }]));
      // getCategories: wallet-specific entry
      global.fetch.mockResolvedValueOnce(allCatsOk([{ _id: 'cat-w1', account: 'w1', name: 'Food', metadata: 'food0' }]));
      global.fetch.mockResolvedValueOnce(ok({ _id: 'new-txn' }));

      await new MoneyloverClient('t').addTransaction({
        walletId: 'w1', categoryId: 'cat-w1', amount: '5000', date: '2026-04-18', note: 'test'
      });
      expect(global.fetch).toHaveBeenCalledTimes(3);
      const body = JSON.parse(global.fetch.mock.calls[2][1].body);
      expect(body.category).toBe('cat-g1');
    });

    it('editTransaction sends full payload with resolved category to /transaction/edit', async () => {
      global.fetch.mockResolvedValueOnce(allCatsOk([{ _id: 'cat-g1', account: 'w1', name: 'Food', metadata: 'food0' }]));
      global.fetch.mockResolvedValueOnce(ok({ _id: 'txn1' }));

      const data = await new MoneyloverClient('t').editTransaction('txn1', {
        walletId: 'w1', categoryId: 'cat-g1', amount: '999', date: '2026-04-18', note: 'updated'
      });
      expect(data).toEqual({ _id: 'txn1' });
      expect(global.fetch).toHaveBeenCalledTimes(2);
      const body = JSON.parse(global.fetch.mock.calls[1][1].body);
      expect(body._id).toBe('txn1');
      expect(body.account).toBe('w1');
      expect(body.category).toBe('cat-g1');
      expect(body.amount).toBe('999');
      expect(body.note).toBe('updated');
    });

    it('deleteTransaction sends _id to /transaction/delete', async () => {
      global.fetch.mockResolvedValueOnce(ok({}));
      await new MoneyloverClient('t').deleteTransaction('txn1');
      const body = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(body).toEqual({ _id: 'txn1' });
    });

    it('addWallet sends name, currency_id, and icon to /wallet/add', async () => {
      global.fetch.mockResolvedValueOnce(ok({ _id: 'w1' }));
      await new MoneyloverClient('t').addWallet({ name: 'Cash', currencyId: 1, icon: 'icon_7' });
      const body = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(body.name).toBe('Cash');
      expect(body.currency_id).toBe(1);
      expect(body.icon).toBe('icon_7');
    });

    it('editWallet sends _id, currency_id (required), and optional fields to /wallet/edit', async () => {
      global.fetch.mockResolvedValueOnce(ok({}));
      await new MoneyloverClient('t').editWallet('w1', { name: 'NewName', currencyId: 30 });
      const body = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(body._id).toBe('w1');
      expect(body.currency_id).toBe(30);
      expect(body.name).toBe('NewName');
    });

    it('deleteWallet sends _id to /wallet/delete', async () => {
      global.fetch.mockResolvedValueOnce(ok({}));
      await new MoneyloverClient('t').deleteWallet('w1');
      const body = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(body).toEqual({ _id: 'w1' });
    });

    it('addCategory sends walletId, name, icon, type to /category/add', async () => {
      global.fetch.mockResolvedValueOnce(ok({ _id: 'cat1' }));
      await new MoneyloverClient('t').addCategory({ walletId: 'w1', name: 'Food', icon: 'ic_food', type: 1 });
      const body = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(body.walletId).toBe('w1');
      expect(body.name).toBe('Food');
      expect(body.icon).toBe('ic_food');
      expect(body.type).toBe(1);
    });

    it('editCategory sends _id, icon (required), and optional name to /category/edit', async () => {
      global.fetch.mockResolvedValueOnce(ok({}));
      await new MoneyloverClient('t').editCategory('cat1', { name: 'Groceries', icon: 'icon_3' });
      const body = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(body._id).toBe('cat1');
      expect(body.icon).toBe('icon_3');
      expect(body.name).toBe('Groceries');
    });

    it('deleteCategory sends _id to /category/delete', async () => {
      global.fetch.mockResolvedValueOnce(ok({}));
      await new MoneyloverClient('t').deleteCategory('cat1');
      const body = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(body).toEqual({ _id: 'cat1' });
    });

    it('transferMoney posts linked outgoing and incoming legs to /transaction/add-multi', async () => {
      global.fetch.mockResolvedValueOnce(
        allCatsOk([
          { _id: 'cat-out-w1', account: 'w1', name: 'Outgoing Transfer', metadata: 'IS_OUTGOING_TRANSFER' },
          { _id: 'cat-in-w2', account: 'w2', name: 'Incoming Transfer', metadata: 'IS_INCOMING_TRANSFER' }
        ])
      );
      global.fetch.mockResolvedValueOnce(ok({ ids: ['tx1', 'tx2'] }));

      const data = await new MoneyloverClient('t').transferMoney({
        fromWalletId: 'w1',
        toWalletId: 'w2',
        amount: 500000,
        date: '2026-12-30',
        note: 'Move to savings',
        excludeReport: true
      });

      expect(data).toEqual({ ids: ['tx1', 'tx2'] });
      expect(global.fetch).toHaveBeenCalledTimes(2);
      expect(global.fetch.mock.calls[1][0]).toBe('https://web.moneylover.me/api/transaction/add-multi');
      expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toEqual({
        action: 'transfermoney',
        transactions: [
          {
            account: 'w1',
            category: 'cat-out-w1',
            amount: 500000,
            note: 'Move to savings',
            displayDate: '2026-12-30',
            exclude_report: true,
            with: [],
            related: true
          },
          {
            account: 'w2',
            category: 'cat-in-w2',
            amount: 500000,
            note: 'Move to savings',
            displayDate: '2026-12-30',
            exclude_report: true,
            with: [],
            related: true
          }
        ]
      });
    });

    it('transferMoney supports cross-currency toAmount and optional transfer fee leg', async () => {
      global.fetch.mockResolvedValueOnce(
        allCatsOk([
          { _id: 'cat-out-w1', account: 'w1', name: 'Outgoing Transfer', metadata: 'IS_OUTGOING_TRANSFER' },
          { _id: 'cat-in-w2', account: 'w2', name: 'Incoming Transfer', metadata: 'IS_INCOMING_TRANSFER' },
          { _id: 'cat-fee-w1', account: 'w1', name: 'Fees & Charges', metadata: 'fees' }
        ])
      );
      global.fetch.mockResolvedValueOnce(ok({ ids: ['tx1', 'tx2', 'tx3'] }));

      await new MoneyloverClient('t').transferMoney({
        fromWalletId: 'w1',
        toWalletId: 'w2',
        amount: '2500000',
        toAmount: '100',
        date: '2026-12-30',
        note: 'Top up USD',
        fee: '11000',
        feeCategoryId: 'cat-fee-w1',
        feeNote: 'Wire fee'
      });

      const body = JSON.parse(global.fetch.mock.calls[1][1].body);
      expect(body.action).toBe('transfermoney');
      expect(body.transactions).toHaveLength(3);
      expect(body.transactions[0].amount).toBe(2500000);
      expect(body.transactions[1].amount).toBe(100);
      expect(body.transactions[2]).toEqual({
        account: 'w1',
        category: 'cat-fee-w1',
        amount: 11000,
        note: 'Wire fee',
        displayDate: '2026-12-30',
        exclude_report: false,
        with: [],
        related: true,
        isFee: true
      });
    });

    it('transferMoney validates distinct wallets, positive amounts, and fee rules without network calls', async () => {
      const client = new MoneyloverClient('t');
      await expect(
        client.transferMoney({ fromWalletId: 'w1', toWalletId: 'w1', amount: 100, date: '2026-12-30' })
      ).rejects.toThrow(/different wallets/);

      for (const badAmount of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, '0', '0.00', '-5', '1e5', '1,000', '   ']) {
        await expect(
          client.transferMoney({ fromWalletId: 'w1', toWalletId: 'w2', amount: badAmount, date: '2026-12-30' })
        ).rejects.toThrow(/positive number/);
      }

      await expect(
        client.transferMoney({ fromWalletId: 'w1', toWalletId: 'w2', amount: 100, toAmount: '-1', date: '2026-12-30' })
      ).rejects.toThrow(/toAmount/);

      await expect(
        client.transferMoney({ fromWalletId: 'w1', toWalletId: 'w2', amount: 100, fee: 0, date: '2026-12-30' })
      ).rejects.toThrow(/fee must be a positive number/);

      await expect(
        client.transferMoney({ fromWalletId: 'w1', toWalletId: 'w2', amount: 100, fee: 5, feeCategoryId: '   ', date: '2026-12-30' })
      ).rejects.toThrow(/feeCategoryId/);

      await expect(
        client.transferMoney({ fromWalletId: 'w1', toWalletId: 'w2', amount: 100, feeWalletId: 'w2', date: '2026-12-30' })
      ).rejects.toThrow(/fee is required/);

      await expect(
        client.transferMoney({ fromWalletId: 'w1', toWalletId: 'w2', amount: 100, outgoingCategoryId: '   ', date: '2026-12-30' })
      ).rejects.toThrow(/outgoingCategoryId/);

      expect(global.fetch).not.toHaveBeenCalled();
    });

    it('transferMoney supports custom feeWalletId, per-leg notes, and wallet-category fallback', async () => {
      // getAllCategories lacks IS_OUTGOING_TRANSFER for w1, has IS_INCOMING_TRANSFER for w2 and global fee cat for w2
      global.fetch.mockResolvedValueOnce(
        allCatsOk([
          { _id: 'cat-in-w2', account: 'w2', name: 'Incoming Transfer', metadata: 'IS_INCOMING_TRANSFER' },
          { _id: 'cat-fee-w2-global', account: 'w2', name: 'Bank Fee', metadata: 'fees' }
        ])
      );
      // getCategories(w1) fallback finds local IS_OUTGOING_TRANSFER
      global.fetch.mockResolvedValueOnce(
        allCatsOk([{ _id: 'cat-out-w1-local', account: 'w1', name: 'Outgoing Transfer', metadata: 'IS_OUTGOING_TRANSFER' }])
      );
      // getCategories(w2) resolves wallet-specific feeCategoryId to global ID
      global.fetch.mockResolvedValueOnce(
        allCatsOk([{ _id: 'cat-fee-w2-local', account: 'w2', name: 'Bank Fee', metadata: 'fees' }])
      );
      global.fetch.mockResolvedValueOnce(ok({ ids: ['tx1', 'tx2', 'tx3'] }));

      await new MoneyloverClient('t').transferMoney({
        fromWalletId: 'w1',
        toWalletId: 'w2',
        amount: 1000,
        date: '2026-12-30',
        note: 'Shared',
        fromNote: 'Out note',
        toNote: 'In note',
        fee: 50,
        feeWalletId: 'w2',
        feeCategoryId: 'cat-fee-w2-local'
      });

      const body = JSON.parse(global.fetch.mock.calls[3][1].body);
      expect(body.transactions[0].category).toBe('cat-out-w1-local');
      expect(body.transactions[0].note).toBe('Out note');
      expect(body.transactions[1].category).toBe('cat-in-w2');
      expect(body.transactions[1].note).toBe('In note');
      expect(body.transactions[2]).toMatchObject({
        account: 'w2',
        category: 'cat-fee-w2-global',
        amount: 50,
        note: 'Shared',
        isFee: true
      });
    });

    it('transferMoney throws clearly when source or destination wallet has no transfer category', async () => {
      global.fetch.mockResolvedValueOnce(allCatsOk([]));
      global.fetch.mockResolvedValueOnce(allCatsOk([]));

      await expect(
        new MoneyloverClient('t').transferMoney({
          fromWalletId: 'w1',
          toWalletId: 'w2',
          amount: 1000,
          date: '2026-12-30'
        })
      ).rejects.toThrow(/IS_OUTGOING_TRANSFER/);

      global.fetch.mockResolvedValueOnce(
        allCatsOk([{ _id: 'cat-out-w1', account: 'w1', name: 'Outgoing Transfer', metadata: 'IS_OUTGOING_TRANSFER' }])
      );
      global.fetch.mockResolvedValueOnce(allCatsOk([]));

      await expect(
        new MoneyloverClient('t').transferMoney({
          fromWalletId: 'w1',
          toWalletId: 'w2',
          amount: 1000,
          date: '2026-12-30'
        })
      ).rejects.toThrow(/IS_INCOMING_TRANSFER/);
    });

    it('addTransaction and editTransaction forward excludeReport, eventId, parentId, and numeric amount', async () => {
      global.fetch
        .mockResolvedValueOnce(allCatsOk([{ _id: 'cat-1', account: 'w1', name: 'Food', metadata: 'food' }]))
        .mockResolvedValueOnce(ok({ _id: 'tx-1' }))
        .mockResolvedValueOnce(allCatsOk([{ _id: 'cat-1', account: 'w1', name: 'Food', metadata: 'food' }]))
        .mockResolvedValueOnce(ok({ _id: 'tx-1' }));

      const client = new MoneyloverClient('t');
      await client.addTransaction({
        walletId: 'w1',
        categoryId: 'cat-1',
        amount: 50000,
        date: '2026-12-30',
        note: 'NAV sync',
        excludeReport: true,
        eventId: 'ev-1',
        parentId: 'p-1'
      });

      const addBody = JSON.parse(global.fetch.mock.calls[1][1].body);
      expect(addBody).toMatchObject({
        account: 'w1',
        category: 'cat-1',
        amount: '50000',
        exclude_report: true,
        event: 'ev-1',
        parent: 'p-1'
      });

      await client.editTransaction('tx-1', {
        walletId: 'w1',
        categoryId: 'cat-1',
        amount: 60000,
        date: '2026-12-30',
        excludeReport: true,
        eventId: 'ev-2'
      });

      const editBody = JSON.parse(global.fetch.mock.calls[3][1].body);
      expect(editBody).toMatchObject({
        _id: 'tx-1',
        amount: '60000',
        exclude_report: true,
        event: 'ev-2'
      });
    });

    it('addWallet/editWallet and addCategory/editCategory forward optional Phase 2 fields', async () => {
      global.fetch
        .mockResolvedValueOnce(ok({ _id: 'w-new' }))
        .mockResolvedValueOnce(ok({ _id: 'w-new' }))
        .mockResolvedValueOnce(ok({ _id: 'c-new' }))
        .mockResolvedValueOnce(ok({ _id: 'c-new' }));

      const client = new MoneyloverClient('t');
      await client.addWallet({
        name: 'Vault',
        currencyId: 4,
        excludeTotal: true,
        initialBalance: -250000
      });
      const addWalletBody = JSON.parse(global.fetch.mock.calls[0][1].body);
      expect(addWalletBody).toMatchObject({
        name: 'Vault',
        currency_id: 4,
        exclude_total: true,
        hasBalance: true,
        transaction: { amount: 250000, typeCategory: 2, note: '' }
      });
      expect(addWalletBody.transaction.displayDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      await client.editWallet('w-new', { currencyId: 4, excludeTotal: false, archived: true });
      const editWalletBody = JSON.parse(global.fetch.mock.calls[1][1].body);
      expect(editWalletBody).toMatchObject({ _id: 'w-new', exclude_total: false, archived: true });

      await client.addCategory({ walletId: 'w1', name: 'Sub', icon: 'icon_3', type: 2, parentId: 'p-cat' });
      expect(JSON.parse(global.fetch.mock.calls[2][1].body)).toMatchObject({ parent: 'p-cat', type: 2 });

      await client.editCategory('c-new', { icon: 'icon_3', parentId: 'p-cat-2' });
      expect(JSON.parse(global.fetch.mock.calls[3][1].body)).toMatchObject({ _id: 'c-new', parent: 'p-cat-2' });
    });

    it('adjustBalance handles default date, USD decimals, category priority, zero delta, and invalid states', async () => {
      const client = new MoneyloverClient('t');
      await expect(client.adjustBalance({ walletId: 'w1', targetBalance: Number.NaN })).rejects.toThrow(/finite number/);
      expect(global.fetch).not.toHaveBeenCalled();

      // Missing/empty balance throws instead of silently assuming 0 VND
      global.fetch.mockResolvedValueOnce(ok([{ _id: 'w1', name: 'Broken', balance: [{}] }]));
      await expect(client.adjustBalance({ walletId: 'w1', targetBalance: 100 })).rejects.toThrow(/Unable to parse current balance/);

      // Delta === 0 -> no-op (only getWallets called)
      global.fetch.mockResolvedValueOnce(
        ok([{ _id: 'w1', name: 'TCBS', balance: [{ VND: '1000000.00' }] }])
      );
      const noopRes = await client.adjustBalance({ walletId: 'w1', targetBalance: 1000000 });
      expect(noopRes).toMatchObject({ adjusted: false, delta: 0, transaction: null });
      expect(global.fetch).toHaveBeenCalledTimes(2);

      // Non-integer target for zero-decimal currency (VND) throws instead of silent no-op
      global.fetch.mockResolvedValueOnce(ok([{ _id: 'w1', name: 'TCBS', balance: [{ VND: '100.00' }] }]));
      await expect(client.adjustBalance({ walletId: 'w1', targetBalance: 100.4 })).rejects.toThrow(/must be an integer/);

      // Explicit categoryId with wrong polarity (income category on negative delta) throws before posting
      global.fetch
        .mockResolvedValueOnce(ok([{ _id: 'w1', name: 'TCBS', balance: [{ VND: '1000.00' }] }]))
        .mockResolvedValueOnce(allCatsOk([{ _id: 'cat-inc', account: 'w1', type: 1, metadata: 'IS_OTHER_INCOME' }]));
      await expect(
        client.adjustBalance({ walletId: 'w1', targetBalance: 500, categoryId: 'cat-inc' })
      ).rejects.toThrow(/requires type 2/);

      // Positive KWD 3-decimal delta with omitted date -> preserves 3 decimals, prefers local category
      global.fetch
        .mockResolvedValueOnce(ok([{ _id: 'w-kwd', name: 'KWD', balance: [{ KWD: '1.000' }] }]))
        .mockResolvedValueOnce(allCatsOk([{ _id: 'other-inc', account: 'other', type: 1, metadata: 'IS_OTHER_INCOME' }]))
        .mockResolvedValueOnce(allCatsOk([{ _id: 'local-inc', account: 'w-kwd', type: 1, metadata: 'IS_OTHER_INCOME' }]))
        .mockResolvedValueOnce(ok({ _id: 'tx-kwd' }));

      const kwdRes = await client.adjustBalance({ walletId: 'w-kwd', targetBalance: 1.234, note: 'KWD NAV' });
      expect(kwdRes).toMatchObject({ adjusted: true, currency: 'KWD', delta: 0.234, excludeReport: true });
      const kwdBody = JSON.parse(global.fetch.mock.calls[8][1].body);
      expect(kwdBody).toMatchObject({ account: 'w-kwd', category: 'local-inc', amount: 0.234, exclude_report: true });
      expect(kwdBody.displayDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      // Foreign-wallet category without shared categories[] array is rejected; shared system category works
      global.fetch
        .mockResolvedValueOnce(ok([{ _id: 'w1', name: 'TCBS', balance: [{ VND: '1000000.00' }] }]))
        .mockResolvedValueOnce(allCatsOk([{ _id: 'foreign-only', account: 'other-wallet', type: 2, metadata: 'IS_OTHER_EXPENSE' }]))
        .mockResolvedValueOnce(allCatsOk([]));
      await expect(
        client.adjustBalance({ walletId: 'w1', targetBalance: 850000, date: '2026-12-30' })
      ).rejects.toThrow(/No IS_OTHER_EXPENSE category found/);

      global.fetch
        .mockResolvedValueOnce(ok([{ _id: 'w1', name: 'TCBS', balance: [{ VND: '1000000.00' }] }]))
        .mockResolvedValueOnce(
          allCatsOk([{ _id: 'global-other-exp', account: 'other-wallet', type: 2, metadata: 'IS_OTHER_EXPENSE', categories: ['sub-1'] }])
        )
        .mockResolvedValueOnce(allCatsOk([]))
        .mockResolvedValueOnce(ok({ _id: 'tx-adj' }));

      const adjRes = await client.adjustBalance({
        walletId: 'w1',
        targetBalance: 850000,
        date: '2026-12-30',
        note: 'NAV reset'
      });
      expect(adjRes).toMatchObject({ adjusted: true, previousBalance: 1000000, targetBalance: 850000, delta: -150000, excludeReport: true });
      const postBody = JSON.parse(global.fetch.mock.calls[15][1].body);
      expect(postBody).toEqual({
        account: 'w1',
        category: 'global-other-exp',
        amount: 150000,
        displayDate: '2026-12-30',
        exclude_report: true,
        note: 'NAV reset',
        with: []
      });
    });

    it('getSearchBalance posts filters to /transaction/search/balance', async () => {
      global.fetch.mockResolvedValueOnce(ok({ inflow: 100, outflow: 40, net: 60 }));
      const res = await new MoneyloverClient('t').getSearchBalance({ accounts: ['w1'], note: 'grab' });
      expect(res).toEqual({ inflow: 100, outflow: 40, net: 60 });
      expect(global.fetch.mock.calls[0][0]).toContain('/transaction/search/balance');
      expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({ accounts: ['w1'], note: 'grab' });
    });
  });
});
