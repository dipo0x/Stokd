/**
 * The receipt Stokd writes on Base for a purchase that settles on Solana: one EAS attestation from Stokd's
 * attester key to the buyer's Base wallet, naming what was bought and linking the Base payment to the Solana
 * delivery. Pure (no env, no network), so the worker, the one-off registration script and the tests share it.
 *
 * What it proves: Stokd's key says so. Every field can be re-checked on public chains: the payment on Base
 * (baseTx), the delivery and the amount on Solana (solanaTx, token, deliveredTo).
 *
 * EAS is a Base predeploy: https://github.com/ethereum-attestation-service/eas-contracts#base
 */
import { decodeAbiParameters, encodeAbiParameters, encodePacked, keccak256, parseAbi, parseAbiParameters, zeroAddress, type Address, type Hex } from 'viem';

export const EAS_ADDRESS: Address = '0x4200000000000000000000000000000000000021';
export const SCHEMA_REGISTRY_ADDRESS: Address = '0x4200000000000000000000000000000000000020';

/**
 * The schema, as registered (field order and spelling are part of its UID: never edit it, register a new one).
 * - orderId      Relay request id of the order (0x + 64 hex).
 * - ticker       The stock as Stokd shows it (COIN).
 * - issuer       Whose token was delivered: xstocks | backpack | ondo.
 * - chain        Where it was delivered: solana.
 * - token        The token's mint address on that chain.
 * - amount       Tokens delivered, in the token's base units (raw, before any issuer multiplier).
 * - decimals     The token's decimals.
 * - usdcPaid     USDC paid on Base, 6 decimals.
 * - baseTx       The payment transaction on Base.
 * - solanaTx     The delivery transaction signature on Solana.
 * - deliveredTo  The Solana address the token was delivered to.
 * - deliveredAt  Unix seconds of the delivery block on Solana.
 */
export const RECEIPT_SCHEMA =
  'bytes32 orderId, string ticker, string issuer, string chain, string token, uint256 amount, uint8 decimals, uint256 usdcPaid, bytes32 baseTx, string solanaTx, string deliveredTo, uint64 deliveredAt';

/**
 * Revocable: a receipt is Stokd's claim about a delivery, so Stokd must be able to withdraw a wrong one, and
 * the withdrawal is itself public (easscan shows the revocation time; nothing disappears quietly). It also lets
 * Stokd revoke anything signed with the key if the key ever leaked.
 */
export const RECEIPT_REVOCABLE = true;
/** No resolver: anyone may attest with this schema, so readers check the attester (Stokd's address) as well. */
export const RECEIPT_RESOLVER: Address = zeroAddress;

/** keccak256(abi.encodePacked(schema, resolver, revocable)), as SchemaRegistry computes it. */
export const schemaUid = (schema: string, resolver: Address, revocable: boolean): Hex =>
  keccak256(encodePacked(['string', 'address', 'bool'], [schema, resolver, revocable]));

export const RECEIPT_SCHEMA_UID = schemaUid(RECEIPT_SCHEMA, RECEIPT_RESOLVER, RECEIPT_REVOCABLE);

const params = parseAbiParameters(RECEIPT_SCHEMA);

export type Receipt = {
  orderId: Hex;
  ticker: string;
  issuer: string;
  chain: string;
  token: string;
  amount: bigint;
  decimals: number;
  usdcPaid: bigint;
  baseTx: Hex;
  solanaTx: string;
  deliveredTo: string;
  deliveredAt: bigint;
};

const BYTES32 = /^0x[0-9a-f]{64}$/;

/** ABI-encodes a receipt as the attestation's `data`. Rejects values that wouldn't read back the same. */
export function encodeReceipt(r: Receipt): Hex {
  const orderId = r.orderId.toLowerCase() as Hex;
  const baseTx = r.baseTx.toLowerCase() as Hex;
  if (!BYTES32.test(orderId)) throw new Error('orderId must be 32 bytes of hex');
  if (!BYTES32.test(baseTx)) throw new Error('baseTx must be 32 bytes of hex');
  if (!Number.isInteger(r.decimals) || r.decimals < 0 || r.decimals > 255) throw new Error('decimals out of range');
  if (r.amount <= 0n || r.usdcPaid <= 0n) throw new Error('amounts must be positive');
  if (r.deliveredAt < 0n || r.deliveredAt >= 2n ** 64n) throw new Error('deliveredAt out of range');
  return encodeAbiParameters(params, [
    orderId,
    r.ticker,
    r.issuer,
    r.chain,
    r.token,
    r.amount,
    r.decimals,
    r.usdcPaid,
    baseTx,
    r.solanaTx,
    r.deliveredTo,
    r.deliveredAt,
  ]);
}

export function decodeReceipt(data: Hex): Receipt {
  const [orderId, ticker, issuer, chain, token, amount, decimals, usdcPaid, baseTx, solanaTx, deliveredTo, deliveredAt] = decodeAbiParameters(params, data);
  return { orderId, ticker, issuer, chain, token, amount, decimals, usdcPaid, baseTx, solanaTx, deliveredTo, deliveredAt };
}

export const easAbi = parseAbi([
  'struct AttestationRequestData { address recipient; uint64 expirationTime; bool revocable; bytes32 refUID; bytes data; uint256 value; }',
  'struct AttestationRequest { bytes32 schema; AttestationRequestData data; }',
  'struct Attestation { bytes32 uid; bytes32 schema; uint64 time; uint64 expirationTime; uint64 revocationTime; bytes32 refUID; address recipient; address attester; bool revocable; bytes data; }',
  'function attest(AttestationRequest request) payable returns (bytes32)',
  'function getAttestation(bytes32 uid) view returns (Attestation)',
  'function version() view returns (string)',
  'event Attested(address indexed recipient, address indexed attester, bytes32 uid, bytes32 indexed schemaUID)',
  'error InvalidSchema()',
  'error NotPayable()',
  'error InvalidExpirationTime()',
  'error Irrevocable()',
  'error InvalidAttestation()',
]);

export const schemaRegistryAbi = parseAbi([
  'struct SchemaRecord { bytes32 uid; address resolver; bool revocable; string schema; }',
  'function register(string schema, address resolver, bool revocable) returns (bytes32)',
  'function getSchema(bytes32 uid) view returns (SchemaRecord)',
  'function version() view returns (string)',
  'event Registered(bytes32 indexed uid, address indexed registerer, SchemaRecord schema)',
  'error AlreadyExists()',
]);

/** The attest() call for a receipt: to the buyer's Base wallet, never expiring, revocable, nothing referenced. */
export function attestArgs(schema: Hex, recipient: Address, data: Hex) {
  return [
    {
      schema,
      data: {
        recipient,
        expirationTime: 0n,
        revocable: RECEIPT_REVOCABLE,
        refUID: `0x${'00'.repeat(32)}` as Hex,
        data,
        value: 0n,
      },
    },
  ] as const;
}

export const easscanUrl = (uid: string) => `https://base.easscan.org/attestation/view/${uid}`;
export const isUid = (v: unknown): v is Hex => typeof v === 'string' && BYTES32.test(v);
