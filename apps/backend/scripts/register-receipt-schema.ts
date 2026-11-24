/**
 * One-off: registers Stokd's receipt schema (src/receipts/schema.ts) in EAS's SchemaRegistry on Base mainnet,
 * paid by the attester key, and prints the schema UID to set as EAS_SCHEMA_UID.
 *
 * Dry run (default): reads only. Checks the chain, whether the schema already exists, simulates register()
 * with eth_call and estimates its gas and cost. Sends nothing; works without a key.
 *
 *   pnpm -C apps/backend exec tsx --env-file=.env scripts/register-receipt-schema.ts
 *
 * Send (one transaction, about 300k gas, well under a cent at Base's usual gas price):
 *
 *   pnpm -C apps/backend exec tsx --env-file=.env scripts/register-receipt-schema.ts --send
 *
 * Reads EAS_ATTESTER_KEY (never printed) and MARKET_RPC_URL (default https://mainnet.base.org).
 * Safe to run twice: the UID is deterministic and an existing schema is reported, not registered again.
 */
import { createPublicClient, createWalletClient, formatEther, http, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';

import { RECEIPT_RESOLVER, RECEIPT_REVOCABLE, RECEIPT_SCHEMA, RECEIPT_SCHEMA_UID, SCHEMA_REGISTRY_ADDRESS, schemaRegistryAbi } from '../src/receipts/schema.js';

const send = process.argv.includes('--send');
const rpc = process.env.MARKET_RPC_URL?.trim() || 'https://mainnet.base.org';
const key = process.env.EAS_ATTESTER_KEY?.trim();
if (key && !/^0x[0-9a-fA-F]{64}$/.test(key)) {
  console.error('EAS_ATTESTER_KEY must be a 0x private key (64 hex characters).');
  process.exit(1);
}
if (send && !key) {
  console.error('--send needs EAS_ATTESTER_KEY.');
  process.exit(1);
}
const account = key ? privateKeyToAccount(key as Hex) : null;
// Without a key, simulate from an arbitrary address: register() is open to anyone.
const from: Address = account?.address ?? '0x000000000000000000000000000000000000dEaD';

const client = createPublicClient({ chain: base, transport: http(rpc, { timeout: 20_000 }) });

const chainId = await client.getChainId();
if (chainId !== 8453) {
  console.error(`RPC is on chain ${chainId}, not Base mainnet (8453).`);
  process.exit(1);
}

console.log('Schema:   ', RECEIPT_SCHEMA);
console.log('Resolver: ', RECEIPT_RESOLVER, '(none)');
console.log('Revocable:', RECEIPT_REVOCABLE);
console.log('UID:      ', RECEIPT_SCHEMA_UID);
console.log('From:     ', from, account ? '(attester key)' : '(no key: dry run from a placeholder address)');

const existing = await client.readContract({ address: SCHEMA_REGISTRY_ADDRESS, abi: schemaRegistryAbi, functionName: 'getSchema', args: [RECEIPT_SCHEMA_UID] });
if (existing.uid === RECEIPT_SCHEMA_UID) {
  console.log('\nAlready registered on Base. Set on the API service:');
  console.log(`EAS_SCHEMA_UID=${RECEIPT_SCHEMA_UID}`);
  console.log(`https://base.easscan.org/schema/view/${RECEIPT_SCHEMA_UID}`);
  process.exit(0);
}

const { result } = await client.simulateContract({
  account: from,
  address: SCHEMA_REGISTRY_ADDRESS,
  abi: schemaRegistryAbi,
  functionName: 'register',
  args: [RECEIPT_SCHEMA, RECEIPT_RESOLVER, RECEIPT_REVOCABLE],
});
if (result !== RECEIPT_SCHEMA_UID) {
  console.error(`Simulation returned UID ${result}, expected ${RECEIPT_SCHEMA_UID}. Not sending.`);
  process.exit(1);
}
const gas = await client.estimateContractGas({
  account: from,
  address: SCHEMA_REGISTRY_ADDRESS,
  abi: schemaRegistryAbi,
  functionName: 'register',
  args: [RECEIPT_SCHEMA, RECEIPT_RESOLVER, RECEIPT_REVOCABLE],
});
const gasPrice = await client.getGasPrice();
console.log(`\nSimulation OK. Gas ${gas}, at ${formatEther(gasPrice, 'gwei')} gwei: about ${formatEther(gas * gasPrice)} ETH (plus a tiny L1 data fee).`);

if (account) {
  const balance = await client.getBalance({ address: account.address });
  console.log(`Attester balance: ${formatEther(balance)} ETH`);
  if (balance < gas * gasPrice * 2n) {
    console.error('Too little ETH on Base to register. Send a little ETH on Base to the attester address first.');
    process.exit(1);
  }
}

if (!send) {
  console.log('\nDry run: nothing sent. Add --send to register.');
  process.exit(0);
}

const wallet = createWalletClient({ account: account!, chain: base, transport: http(rpc, { timeout: 20_000 }) });
const hash = await wallet.writeContract({
  address: SCHEMA_REGISTRY_ADDRESS,
  abi: schemaRegistryAbi,
  functionName: 'register',
  args: [RECEIPT_SCHEMA, RECEIPT_RESOLVER, RECEIPT_REVOCABLE],
  gas: (gas * 12n) / 10n,
});
console.log(`Sent: https://basescan.org/tx/${hash}`);
const receipt = await client.waitForTransactionReceipt({ hash, timeout: 120_000 });
if (receipt.status !== 'success') {
  console.error('The registration transaction reverted.');
  process.exit(1);
}
const after = await client.readContract({ address: SCHEMA_REGISTRY_ADDRESS, abi: schemaRegistryAbi, functionName: 'getSchema', args: [RECEIPT_SCHEMA_UID] });
if (after.uid !== RECEIPT_SCHEMA_UID) {
  console.error('Mined, but the registry does not show the schema yet. Re-run this script in a minute to check.');
  process.exit(1);
}
console.log('\nRegistered. Set on the API service:');
console.log(`EAS_SCHEMA_UID=${RECEIPT_SCHEMA_UID}`);
console.log(`https://base.easscan.org/schema/view/${RECEIPT_SCHEMA_UID}`);
