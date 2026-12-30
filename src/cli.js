#!/usr/bin/env node
import { SERVER_VERSION, startMoneyloverServer } from './server.js';

if (process.argv.includes('--version') || process.argv.includes('-v')) {
  console.log(SERVER_VERSION);
  process.exit(0);
}

startMoneyloverServer().catch(error => {
  const err = error instanceof Error ? error : new Error(String(error));
  console.error('Money Lover MCP server failed to start:', err.message);
  process.exitCode = 1;
});
