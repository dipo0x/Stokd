/**
 * Sets up the live "money moved" webhooks (src/market/walletWatch.ts) and puts every existing Stokd wallet on them.
 *
 *   pnpm -C apps/backend exec tsx --env-file=.env scripts/wallet-webhooks.ts            # dry run: says what it would do
 *   pnpm -C apps/backend exec tsx --env-file=.env scripts/wallet-webhooks.ts --apply    # does it
 *
 * Alchemy (needs ALCHEMY_AUTH_TOKEN, from dashboard.alchemy.com > Webhooks > Auth token):
 *   without ALCHEMY_WEBHOOK_ID it creates an Address Activity webhook on Base mainnet pointing at
 *   API_PUBLIC_URL/v1/webhooks/alchemy, and writes its id and signing key into .env.
 * Moralis (needs MORALIS_API_KEY):
 *   writes the account's streams secret into .env as MORALIS_STREAM_SECRET; without MORALIS_STREAM_ID it creates a
 *   Base mainnet stream pointing at API_PUBLIC_URL/v1/webhooks/moralis and writes its id. Moralis tests the URL when
 *   the stream is created, so the deployed API must already have MORALIS_STREAM_SECRET set (run once, set the
 *   secret on the server, run again).
 * Then every user's wallet is added to both (safe to repeat: adding a watched address again changes nothing).
 *
 * Secrets go straight into .env and are never printed.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import postgres from 'postgres';

const apply = process.argv.includes('--apply');
const ENV_FILE = resolve(import.meta.dirname, '../.env');
const api = (process.env.API_PUBLIC_URL?.trim() || 'https://api.stokdapp.xyz').replace(/\/$/, '');
const e = (k: string) => process.env[k]?.trim() || undefined;

function setEnv(key: string, value: string) {
  process.env[key] = value;
  if (!apply) return;
  let text = readFileSync(ENV_FILE, 'utf8');
  const line = `${key}=${value}`;
  text = new RegExp(`^${key}=.*$`, 'm').test(text) ? text.replace(new RegExp(`^${key}=.*$`, 'm'), line) : `${text.replace(/\n?$/, '\n')}${line}\n`;
  writeFileSync(ENV_FILE, text);
  console.log(`  wrote ${key} to .env`);
}

async function call(url: string, init: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

async function wallets(): Promise<string[]> {
  const url = e('DATABASE_URL');
  if (!url) throw new Error('DATABASE_URL is not set');
  const sql = postgres(url, { max: 1 });
  try {
    const rows = await sql<{ address: string }[]>`select address from users`;
    return rows.map((r) => r.address.toLowerCase());
  } finally {
    await sql.end();
  }
}

async function alchemy(addresses: string[]) {
  const token = e('ALCHEMY_AUTH_TOKEN');
  if (!token) return console.log('Alchemy: skipped (ALCHEMY_AUTH_TOKEN not set)');
  const headers = { 'content-type': 'application/json', 'X-Alchemy-Token': token };
  let id = e('ALCHEMY_WEBHOOK_ID');
  if (!id) {
    console.log(`Alchemy: ${apply ? 'creating' : 'would create'} an Address Activity webhook -> ${api}/v1/webhooks/alchemy`);
    if (!apply) return;
    const r = await call('https://dashboard.alchemy.com/api/create-webhook', {
      method: 'POST',
      headers,
      body: JSON.stringify({ network: 'BASE_MAINNET', webhook_type: 'ADDRESS_ACTIVITY', webhook_url: `${api}/v1/webhooks/alchemy`, addresses: addresses.slice(0, 500) }),
    });
    id = r.data.id as string;
    setEnv('ALCHEMY_WEBHOOK_ID', id);
    setEnv('ALCHEMY_WEBHOOK_SIGNING_KEY', r.data.signing_key as string);
  }
  console.log(`Alchemy: ${apply ? 'adding' : 'would add'} ${addresses.length} wallets to webhook ${id}`);
  if (!apply) return;
  for (let i = 0; i < addresses.length; i += 500) {
    await call('https://dashboard.alchemy.com/api/update-webhook-addresses', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ webhook_id: id, addresses_to_add: addresses.slice(i, i + 500), addresses_to_remove: [] }),
    });
  }
}

const TRANSFER_ABI = [
  {
    anonymous: false,
    inputs: [
      { indexed: true, name: 'from', type: 'address' },
      { indexed: true, name: 'to', type: 'address' },
      { indexed: false, name: 'value', type: 'uint256' },
    ],
    name: 'Transfer',
    type: 'event',
  },
];

async function moralis(addresses: string[]) {
  const key = e('MORALIS_API_KEY');
  if (!key) return console.log('Moralis: skipped (MORALIS_API_KEY not set)');
  const headers = { 'content-type': 'application/json', 'x-api-key': key };
  const settings = await call('https://api.moralis-streams.com/settings', { headers });
  if (settings?.secretKey && settings.secretKey !== e('MORALIS_STREAM_SECRET')) {
    console.log(`Moralis: ${apply ? 'saving' : 'would save'} the streams secret`);
    setEnv('MORALIS_STREAM_SECRET', settings.secretKey as string);
  }
  let id = e('MORALIS_STREAM_ID');
  if (!id) {
    console.log(`Moralis: ${apply ? 'creating' : 'would create'} a Base stream -> ${api}/v1/webhooks/moralis`);
    if (!apply) return;
    const r = await call('https://api.moralis-streams.com/streams/evm', {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        webhookUrl: `${api}/v1/webhooks/moralis`,
        description: 'Stokd wallets: ERC-20 transfers',
        tag: 'stokd-wallets',
        chainIds: ['0x2105'],
        includeNativeTxs: false,
        includeContractLogs: true,
        abi: TRANSFER_ABI,
        topic0: ['Transfer(address,address,uint256)'],
      }),
    });
    id = r.id as string;
    setEnv('MORALIS_STREAM_ID', id);
  }
  console.log(`Moralis: ${apply ? 'adding' : 'would add'} ${addresses.length} wallets to stream ${id}`);
  if (!apply) return;
  for (let i = 0; i < addresses.length; i += 500) {
    await call(`https://api.moralis-streams.com/streams/evm/${id}/address`, { method: 'POST', headers, body: JSON.stringify({ address: addresses.slice(i, i + 500) }) });
  }
}

const list = await wallets();
console.log(`${list.length} Stokd wallets. ${apply ? 'Applying.' : 'Dry run (pass --apply to do it).'}`);
await alchemy(list).catch((err) => console.error('Alchemy failed:', (err as Error).message));
await moralis(list).catch((err) => console.error('Moralis failed:', (err as Error).message));
