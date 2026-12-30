# Money Lover MCP Server

[![npm version](https://img.shields.io/npm/v/moneylover-mcp-server)](https://www.npmjs.com/package/moneylover-mcp-server)
[![license](https://img.shields.io/npm/l/moneylover-mcp-server)](LICENSE.md)

Node.js implementation of a Model Context Protocol (MCP) server that wraps the unofficial Money Lover REST API (`AuthJWT`). The server exposes 36 MCP tools covering authentication, wallets, categories, transactions, atomic wallet transfers, balance adjustments, search totals, events, debts, and static configuration — enabling AI assistants or MCP-compatible clients to query and manage personal finance data.

## Features

- Auto-authentication via `EMAIL`/`PASSWORD` environment variables — no token passing required for most tools.
- 24 read tools covering user info, wallets, categories, transactions, search totals, events, debts, icons, providers, and static config.
- 11 write tools: create, update, and delete transactions, wallets, and categories, plus wallet transfers and balance adjustments.
- Large responses truncated automatically to keep LLM context manageable (configurable via `limit` parameter).
- Stdio-based server compatible with Claude Code, Claude Desktop, Cursor, and any MCP host.
- Token caching per email under `~/.moneylover-mcp/` with automatic refresh on auth errors.

## Prerequisites

- Node.js 22 or newer.
- Money Lover account credentials.

## Installation

```bash
npm install
```

## Usage

Launch the MCP server over stdio:

```bash
npm start
```

### Project-scoped Configuration (Claude Code)

Add `.mcp.json` at the project root:

```json
{
  "mcpServers": {
    "moneylover": {
      "command": "node",
      "args": ["/absolute/path/to/moneylover-mcp-server/src/server.js"],
      "env": {
        "EMAIL": "your@email.com",
        "PASSWORD": "your-password"
      }
    }
  }
}
```

And enable it in `.claude/settings.json`:

```json
{ "enabledMcpjsonServers": ["moneylover"] }
```

### Global Configuration (Claude Desktop / Antigravity / Codex)

```json
{
  "mcpServers": {
    "moneylover": {
      "command": "npx",
      "args": ["-y", "moneylover-mcp-server@latest"],
      "env": {
        "EMAIL": "your@email.com",
        "PASSWORD": "your-password"
      }
    }
  }
}
```

## Available Tools

### Auth

| Tool | Description | Arguments |
|------|-------------|-----------|
| `login` | Retrieve a JWT token. | `email`, `password` |

### User

| Tool | Description | Arguments |
|------|-------------|-----------|
| `get_user_info` | Profile associated with the session. | — |
| `get_user_account` | Devices and active sessions. | — |
| `get_user_profile` | Extended profile data. | — |

### Wallets

| Tool | Description | Arguments |
|------|-------------|-----------|
| `get_wallets` | List all wallets. | — |
| `get_wallet_balance` | Balance summary for a wallet. | `walletId` |
| `get_shared_wallets` | Wallets shared with other users. | — |
| `get_awaiting_shared_wallets` | Pending share invitations. | — |
| `add_wallet` | Create a new wallet. | `name`, `currencyId`; optional `icon`, `excludeTotal`, `accountType`, `initialBalance`, `initialBalanceDate`, `initialBalanceNote` |
| `edit_wallet` | Update wallet name, icon, currency, or flags. | `walletId`, `currencyId` (required by API); optional `name`, `icon`, `excludeTotal`, `archived`, `accountType` |
| `delete_wallet` | Delete a wallet permanently. | `walletId` |

### Categories

| Tool | Description | Arguments |
|------|-------------|-----------|
| `get_categories` | Categories for a specific wallet. | `walletId` |
| `get_all_categories` | All categories across wallets (filterable). | optional `walletId`, `metadata`, `limit` (default 50, max 2000) |
| `add_category` | Create a category in a wallet. | `walletId`, `name`, `icon` (use `get_icons` to get valid names, e.g. `icon_3`), `type` (1=income, 2=expense); optional `parentId` |
| `edit_category` | Rename a category or change its icon/parent. | `categoryId`, `icon` (required by API even when only renaming); optional `name`, `parentId` |
| `delete_category` | Delete a category. | `categoryId` |


### Transactions

| Tool | Description | Arguments |
|------|-------------|-----------|
| `get_transactions` | Transactions in a date range. | `walletId`, `startDate`, `endDate` (YYYY-MM-DD) |
| `add_transaction` | Create a transaction. Category IDs from `get_categories` are resolved to global IDs automatically. | `walletId`, `categoryId`, `amount`, `date`; optional `note`, `with`, `excludeReport`, `eventId`, `parentId` |
| `adjust_balance` | Adjust a wallet to an exact target balance (defaults to `excludeReport=true`). | `walletId`, `targetBalance`; optional `date`, `note`, `excludeReport`, `categoryId` |
| `transfer_money` | Transfer money between wallets. Transfer categories are resolved automatically. | `fromWalletId`, `toWalletId`, `amount`, `date`; optional `toAmount`, `note`, `fromNote`, `toNote`, `excludeReport`, `fee`, `feeCategoryId`, `feeWalletId`, `feeNote`, `outgoingCategoryId`, `incomingCategoryId` |
| `edit_transaction` | Update a transaction. The API requires the full payload on every edit — fetch the transaction first if you need current values. `categoryId` is resolved to global automatically. | `transactionId`, `walletId`, `categoryId`, `amount`, `date`; optional `note`, `with`, `excludeReport`, `eventId`, `parentId` |
| `delete_transaction` | Delete a transaction. | `transactionId` |
| `search_transactions` | Search transactions with Money Lover filters (`accounts`, `categoryIDs`, `note`, `startDate`, `endDate`, `amount`, `with`). | optional `filters`, `limit` (default 20) |
| `get_search_balance` | Aggregate total inflow, outflow, and net balance for a search filter set. | optional `filters` |
| `get_debt_transactions` | Transactions flagged as debts/loans. | — |
| `get_related_transactions` | Related transactions by ID list. | `ids` (array) |
| `get_related_transactions_by_category` | Related transactions for a category. | `categoryId` |
| `get_related_transactions_by_wallet` | Related transactions for a wallet. | `walletId` |
| `get_transaction_search_config` | Available search filter options. | optional `limit` (default 20) |



### Static & Config

| Tool | Description | Arguments |
|------|-------------|-----------|
| `get_events` | Saving goals/events for a wallet. | `walletId`; optional `limit` (default 50) |
| `get_debts` | Open debts in a wallet. | `walletId` |
| `get_icons` | Icon pack metadata. | optional `pack` (default "default") |
| `get_linked_providers` | Supported bank providers. | — |
| `get_currencies` | Currency catalogue. | optional `limit` (default 100) |
| `get_exchange_rates` | USD-based exchange rate snapshot. | — |
| `get_other_config` | Miscellaneous runtime configuration. | — |

## Tool Usage Examples

Prompt examples, required vs optional fields, gotchas, and common multi-step patterns for every tool: **[docs/examples.md](docs/examples.md)**.

## Library Usage

```javascript
import { MoneyloverClient } from './src/moneyloverClient.js';

const token = await MoneyloverClient.getToken(email, password);
const client = new MoneyloverClient(token);

const wallets = await client.getWallets();
const txns = await client.getTransactions(walletId, '2026-01-01', '2026-04-30');
await client.addTransaction({ walletId, categoryId, amount: '50000', date: '2026-04-18' });
await client.editTransaction('txn-id', { amount: '60000', note: 'updated' });
await client.deleteTransaction('txn-id');
```

## Testing

### Unit Tests

Mocked unit tests — no live API calls required:

```bash
npm test
```

### Integration Tests (mcp-tester)

The `tests/mcp-tester/` directory contains optional YAML suites (`read-tools.yaml`, `write-create.yaml`, `write-edit.yaml`, `write-delete.yaml`) for end-to-end LLM tool testing with `mcp-tester`.

## Security Notes

- Never commit real credentials or tokens.
- Cached tokens live in `~/.moneylover-mcp/` restricted to the current user.
- Delete that directory to revoke all cached sessions.

## Credits

Built on top of earlier Money Lover MCP work by [Ferdhika Yudira (`ferdhika31/moneylover-mcp`)](https://github.com/ferdhika31/moneylover-mcp) and [Juan Sebastián (`juansebashr/moneylover-mcp`)](https://github.com/juansebashr/moneylover-mcp), licensed under ISC.
