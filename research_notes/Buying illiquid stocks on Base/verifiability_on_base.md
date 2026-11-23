# Verifiability on Base of stock purchases that settle off Base (Relay -> Solana xStocks, Ondo on other chains)

Research date: 22 November 2026. Base mainnet (8453) only. No transactions were sent; "on-chain read" below means a read-only `eth_call` / `eth_estimateGas` against `https://mainnet.base.org` at about block 60,983,887, or a `getAccountInfo` against `https://api.mainnet-beta.solana.com`.

Conditions at time of check (on-chain reads): Base gas price 0.006 gwei (base fee 0.005 gwei); ETH/USD 1,711.89 from the Chainlink ETH/USD feed on Base (`0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70`, `updatedAt` 1795387144 = 22 Nov 2026). All dollar costs below use these two numbers and scale linearly with gas price.

---

## 1. Ethereum Attestation Service (EAS) on Base

### Takeaway
EAS is a predeploy on Base (`0x4200…0021`, registry `0x4200…0020`), needs no sign-up or fee, and an on-chain attestation carrying a full purchase record (about 600 bytes) costs under one US cent at current gas. A resolver cannot read another contract's events, but it can enforce "this attestation was created inside the payment transaction" by only accepting attestations whose attester is Stokd's router contract, which is the same pattern Coinbase Verifications uses (resolver restricts attesters and indexes attestations for on-chain lookup).

### Cited Findings
- EAS addresses on Base mainnet: EAS `0x4200000000000000000000000000000000000021`, SchemaRegistry `0x4200000000000000000000000000000000000020` (listed as v1.0.1), EIP712Proxy `0xF095fE4b23958b08D38e52d5d5674bBF0C03cbF6`, Indexer `0x37AC6006646f2e687B7fB379F549Dc7634dF5b84` (v1.2.0) — [eas-contracts README](https://github.com/ethereum-attestation-service/eas-contracts#base)
- On-chain read confirms code at all four addresses; `version()` returns `1.4.1-beta.3` for EAS and `1.3.1-beta.2` for SchemaRegistry (newer than the README's version label, so the predeploy implementations have been upgraded) — on-chain read; [Basescan EAS](https://basescan.org/address/0x4200000000000000000000000000000000000021), [Basescan SchemaRegistry](https://basescan.org/address/0x4200000000000000000000000000000000000020)
- Coinbase's own repo labels both as "(Predeploy)" on Base — [coinbase/verifications README](https://github.com/coinbase/verifications)
- Registering a schema: `SchemaRegistry.register({ schema: "<solidity-style field list>", resolverAddress, revocable })`; schema UID is deterministic. Attesting: `eas.attest({ schema, data: { recipient, expirationTime, revocable, refUID, data, value } })` returns the attestation UID; `multiAttest` batches several — [eas-sdk README](https://github.com/ethereum-attestation-service/eas-sdk)
- Schema UID = keccak256(abi.encodePacked(schema, resolver, revocable)); verified by computing the UID for `"string statement"` / no resolver / revocable and reading it back from the Base SchemaRegistry (`0xf58b8b21…cafe` exists) — on-chain read; [SchemaRegistry on Basescan](https://basescan.org/address/0x4200000000000000000000000000000000000020)
- Off-chain attestations: created with `eas.getOffchain().signOffchainAttestation(...)`, a typed-data signature over a domain (name, version, chainId, verifyingContract); they are shared/stored by the app, verified with `verifyOffchainAttestationSignature`; they can be anchored on-chain with `eas.timestamp(uid)` and revoked with `eas.revokeOffchain(uid)` (both are transactions) — [eas-sdk README](https://github.com/ethereum-attestation-service/eas-sdk)
- Delegated attestations: `attestByDelegation` takes the attester's signature and deadline; "Use a different account to send and pay for the attestation" (attester = signer, gas payer = sender) — [eas-sdk README](https://github.com/ethereum-attestation-service/eas-sdk)
- Revocation: `eas.revoke({ schema, data: { uid } })`; only possible if the schema and the attestation were created revocable — [eas-sdk README](https://github.com/ethereum-attestation-service/eas-sdk)
- Resolver contracts: `SchemaResolver` exposes `attest/multiAttest/revoke/multiRevoke`, all `onlyEAS`; child contracts implement `onAttest(Attestation calldata attestation, uint256 value) returns (bool)` and `onRevoke(...)`; returning false rejects the attestation; `isPayable()` defaults to false — [SchemaResolver.sol](https://github.com/ethereum-attestation-service/eas-contracts/blob/master/contracts/resolver/SchemaResolver.sol)
- Coinbase Verifications on Base: Coinbase Indexer `0x2c7eE1E5f416dfF40054c27A62f7B357C4E8619C`, Coinbase Attester `0x357458739F90461b99789350868CD7CF330Dd7EE`, Coinbase Resolver `0xD867CbEd445c37b0F95Cc956fe6B539BdEf7F32f`; schema IDs: Verified Account `0xf8b05c79f090979bf4a80270aba232dff11a10d9ca55c4f88de95317970f0de9`, Verified Country `0x1801901fabd0e6189356b4fb52bb0ab855276d84f7ec140839fbd1f6801ca065`, Coinbase One `0x254bd1b63e0591fefa66818ca054c78627306f253f86be6023725a67ee6bf9f4` — [coinbase/verifications README](https://github.com/coinbase/verifications)
- How Base apps/contracts consume them: call the Coinbase Indexer with (recipient, schemaId) to get the latest attestation UID, then fetch the attestation from EAS; "verifying the schema ID should be sufficient in most cases" because the resolver only lets permitted attesters use the schema — [coinbase/verifications README](https://github.com/coinbase/verifications); OnchainKit exposes the same lookup off-chain — [OnchainKit getAttestations](https://docs.base.org/onchainkit/identity/get-attestations)
- Explorer: base.easscan.org has a public GraphQL endpoint with no key; at time of check it reported 3,684,595 attestations and 2,061 schemas on Base — live query to [base.easscan.org/graphql](https://base.easscan.org/graphql)
- Measured cost (read-only `eth_estimateGas`, no resolver): registering the 14-field schema proposed in section 7 = 289,964 gas (about 0.0000017 ETH, about $0.003, one-time); one on-chain attestation with 608 bytes of encoded data = 627,986 gas (about 0.0000038 ETH, about $0.0064) plus an L1 data fee of about 2.3e9 wei (negligible) — on-chain estimate against [EAS on Base](https://basescan.org/address/0x4200000000000000000000000000000000000021)
- Atomic batching for the web wallet: Base Account supports `wallet_sendCalls` (EIP-5792); `atomicRequired: true` gives all-or-nothing batches; status via `wallet_getCallsStatus`; a `paymasterService` capability can sponsor gas — [Base docs wallet_sendCalls](https://docs.base.org/base-account/reference/core/provider-rpc-methods/wallet_sendCalls), [Base batch transactions guide](https://docs.base.org/base-account/improve-ux/batch-transactions), [EIP-5792](https://eips.ethereum.org/EIPS/eip-5792)
- USDC on Base (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`) exposes `PERMIT_TYPEHASH` equal to the EIP-2612 typehash and `TRANSFER_WITH_AUTHORIZATION_TYPEHASH` equal to the EIP-3009 typehash, so an EOA can pay through a wrapper contract in one transaction with a signed permit — on-chain read; [USDC on Basescan](https://basescan.org/address/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913)

### Inferences
- Who attests decides what is proven. In EAS the attester is the caller of `attest` (or the signer for delegated attestations). Three options: (a) Stokd backend key attests: proves only "Stokd says so", although every field can be cross-checked against public chains; (b) the user attests: proves the user's own claim, weak; (c) a Stokd router contract attests inside the payment transaction: the attester is immutable code, so the attestation proves the payment happened in that transaction with those amounts. Option (c) for the payment leg plus option (a) for the delivery leg is the strongest combination available without a cross-chain proof.
- A resolver cannot "check the Relay depository event": contracts cannot read logs, and `RelayDepository.depositErc20` writes no per-order storage (it only transfers and emits, see section 2). The workable equivalent is a resolver that requires `attestation.attester == StokdRouter`, where the router only calls `EAS.attest` after its own `depositErc20` call succeeded in the same transaction.
- EOA path: one transaction to the router using a USDC permit (or approve + buy as two transactions). Base Account path: `wallet_sendCalls([USDC.approve(router), router.buy(...)])` with `atomicRequired: true`; `msg.sender` at the router is the smart account, so the attestation recipient is the same wallet W in both cases.
- Copy Coinbase's indexer idea: have the resolver store `purchaseUidByOrderId[orderId]` and a per-wallet list so other Base contracts can read receipts on-chain without an off-chain indexer (EAS itself has no on-chain lookup by recipient; the generic EAS Indexer at `0x37AC…5b84` is an alternative).
- Cost per purchase for two attestations (payment + delivery) is roughly 1.2M to 1.4M gas, about 1.5 US cents at today's gas; a 10x gas spike keeps it near 15 cents. Storing fewer bytes (for example dropping fields that are already in the referenced attestation) cuts this roughly in proportion.
- Off-chain attestations are free but cannot be read by contracts, so they miss the "other Base apps/contracts can read" goal; they are a fallback only.

### Gaps
- docs.attest.org pages returned only a title to the fetch tool (JavaScript-rendered), so EAS facts come from the GitHub READMEs and contract source rather than the docs site.
- Did not find a first-party statement of how base.easscan.org renders contract attesters versus EOAs; assumed it displays attester address, decoded fields, refUID links and revocation status as on other easscan deployments.
- Whether any Base-native app (Base App feed, Basenames profile) surfaces third-party EAS schemas automatically was not found; Coinbase's own schemas are the only ones documented as first-class.

---

## 2. A Stokd purchase receipt on Base (router event, receipt token) and what it proves

### Takeaway
A router is feasible and cheap: Relay's Base depository lets any contract deposit on behalf of a named depositor with the order id, so Stokd can route USDC -> router -> depository, emit its own `Purchase` event and attest in the same transaction. This proves payment, wallet, amount, time, order id and the intended stock/recipient on Base; it does not prove delivery on the other chain, which Relay only attests on its own Relay Chain, not on Base.

### Cited Findings
- Relay's v2 depository on Base is `0x4cd00e387622c35bddb9b4c962c136462338bc31` (same address on Ethereum and BNB); Solana depository program `99vQwtBwYtrqqD9YSXbdum3KBdxPAVxYTaQ3cfnJSrN2`, vault `7uTT8Xi5RWXzy7h9XL244GRgEycDYDhLjr3ZyNdXi8pZ` — live read of [api.relay.link/chains](https://api.relay.link/chains) (no key)
- Depository source: `depositErc20(address depositor, address token, uint256 amount, bytes32 id)` pulls tokens from `msg.sender` and emits `RelayErc20Deposit(address from, address token, uint256 amount, bytes32 id)` where `from` is `depositor` (or `msg.sender` if `depositor == address(0)`); there is also `depositErc20(depositor, token, id)` using the full allowance and `depositNative(depositor, id)`; no per-id storage is written; withdrawals go through `execute(CallRequest, signature)` signed by the allocator — [RelayDepository.sol](https://github.com/relayprotocol/relay-settlement/blob/main/contracts/depository-evm/src/RelayDepository.sol)
- On-chain read of the Base depository: 8,628 bytes of code; `allocator()` = `0x63C1d3E9C646184529C5694630a01C00dF171b56`; `owner()` = `0xF61A305199fa1135d76FFaB3752D42F55cBd775A` — on-chain read; [Basescan](https://basescan.org/address/0x4cd00e387622c35bddb9b4c962c136462338bc31)
- Relay quotes expose `protocol.v2` with an `orderId` and `paymentDetails` (origin chain, Depository address, currency, amount); `orderId` is the bytes32 passed to the depository and emitted in the deposit event; `requestId` is the API-level id and "is not derivable from on-chain data alone"; the same deposit event fires whether the depositor calls directly or through a router such as ERC20Router or Multicaller — [Relay docs: for apps](https://docs.relay.link/references/protocol/guides/for-apps)
- Relay's Oracle attests deposits (MINT on Hub), fills (TRANSFER user -> solver) and refunds; attestations are submitted to the Oracle contract on the Relay Chain and are visible on explorer.chain.relay.link; verification "reads chain data" and no gas is spent on origin or destination chains — [Relay docs: oracle](https://docs.relay.link/references/protocol/components/oracle), [for apps](https://docs.relay.link/references/protocol/guides/for-apps)
- Relay Chain id 537713; Hub `0xDDD361727C22A01EB137880678A20b0BEaE69318`; Oracle `0xd4b9fdB83C723c096d7fBE72da252aa23f1387aa`; Allocator on Aurora `0x7EdA04920F22ba6A2b9f2573fd9a6F6F1946Ff9f` — [Relay docs: addresses](https://docs.relay.link/references/protocol/addresses)
- Status API: `GET https://api.relay.link/intents/status/v3?requestId=…` returns `status` (waiting, depositing, pending, submitted, success, failure, refund; only success and refund are final), `inTxHashes` (origin), `txHashes` (destination), `originChainId`, `destinationChainId`, `updatedAt`; the API key is optional — [Relay API: get intents status v3](https://docs.relay.link/references/api/get-intents-status-v3)
- Relay audits: Spearbit (Feb 2025, Depository), Certora (June 2025, Depository), Zellic (Nov 2025, settlement; April 2026, Oracle) — [Relay docs: audits](https://docs.relay.link/references/protocol/audits)

### Inferences
- What a router transaction proves, with only Base consensus as the trust assumption: wallet W transferred exactly X USDC at block time T into the genuine Relay depository under order id O, and (because W signed the call) W declared ticker S, destination chain, destination token and recipient R. If the router also verifies a Stokd `QUOTE_SIGNER` signature over (orderId, ticker, minSharesOut, recipient, expiry), it additionally proves Stokd quoted N shares for that order.
- What it does not prove: that the solver delivered, how many shares arrived, or that R still holds them. Relay's fill attestation exists but lives on Relay Chain (537713); there is no light client for that chain on Base, so a Base contract cannot verify it. It can be referenced (Relay Chain tx hash) as additional public evidence.
- Delivery can be confirmed back on Base later only by someone posting it: a Stokd attester key (cheapest), several independent attesters, or one of the cross-chain read mechanisms in section 3. The poster should include the Solana signature, slot, block time, mint, recipient token account and raw amount so anyone can re-check on Solana.
- Receipt token options: (i) soulbound ERC-1155/721 minted by the router makes the receipt visible in wallets but adds nothing to proof beyond the event and attestation; (ii) a transferable ERC-20 "position" token would look like a synthetic or wrapped security that is not redeemable for the underlying and could mislead users and judges; not recommended. EAS attestations already give an explorer-visible, contract-readable record, so a token is optional polish.
- Because the depository credits `depositor`, the router should pass `depositor = user` so Relay's refund and order matching still key on the user; the router never holds funds across transactions.
- Router gas is expected to be in the 120k to 180k range on top of the attestation (USDC transferFrom + approve/transferFrom into depository + event); not measured.

### Gaps
- Not verified with a live order that Relay's solver/oracle accepts a deposit made by a third-party router with `depositor = user` for an xStock route, and how refunds are addressed in that case (needs one small real mainnet purchase; the docs imply it works because Relay's own routers do the same).
- Format of `requestId` (bytes32 hex vs other) not confirmed from the docs.
- No documented public API for fetching Relay Oracle attestations; only the Relay Chain explorer is mentioned.

---

## 3. Trust-minimised proof of delivery / holdings (reading Solana or Ethereum state from Base)

### Takeaway
No option found is simultaneously live on Base mainnet, able to read Solana Token-2022 balances, free of sign-up, and buildable in two weeks. Wormhole Queries is the closest fit technically (Guardian-signed `sol_account` reads verifiable in an EVM contract) but requires requesting an API key; lzRead documents EVM data chains only; Chainlink CCIP/CRE need a Solana-side program or an onboarding step. For assets on Ethereum L1 (Ondo), an L1 storage proof against Base's L1Block predeploy is a genuine trust-minimised path but is heavier work.

### Cited Findings
- Wormhole Queries supports five query types: `eth_call`, `eth_call_by_timestamp`, `eth_call_with_finality`, `sol_account` (read one or more Solana accounts, like getMultipleAccounts) and `sol_pda` — [Wormhole Queries supported methods](https://wormhole.com/docs/products/queries/reference/supported-methods/)
- Wormhole Queries: results are Guardian-signed and verified by a contract on the consuming chain; most queries "resolve in under one second"; getting started requires you to "request an API key"; the service is described as needing no gas for the query itself — [Wormhole Queries overview](https://wormhole.com/docs/products/queries/overview/)
- Base (Wormhole chain id 30) is listed as supported for the eth_call query family; Solana appears in the mainnet table — [Wormhole Queries supported networks](https://wormhole.com/docs/products/queries/reference/supported-networks/)
- A search summary of the Queries docs described the product as "currently in closed beta" — [Wormhole Queries overview (older URL)](https://wormhole.com/docs/build/queries/overview); the current overview page fetched did not repeat the phrase but still requires an API key
- LayerZero lzRead: the docs list Arbitrum, Base, Ethereum and Optimism mainnet as data chains and the launch blog lists Ethereum, Base, Polygon, Avalanche, BNB Chain, Optimism and Arbitrum; neither lists Solana as a data chain — [lzRead overview](https://docs.layerzero.network/v2/developers/evm/lzread/overview), [lzRead blog](https://layerzero.network/blog/lzread-power-your-app-with-omnichain-data)
- Chainlink CCIP is live on both Base and Solana mainnet (both appear in the public CCIP directory API) — [CCIP directory API: chains](https://docs.chain.link/api/ccip/v1/chains?environment=mainnet)
- Chainlink CRE went live in November 2025 with developers "gradually onboarded" / sign-up — [Chainlink CRE launch post](https://blog.chain.link/chainlink-runtime-environment-now-live/)
- Base-Solana bridge supports arbitrary Solana -> Base calls: a call attached to a Solana message executes on Base from the sender's deterministic Twin contract, which is `msg.sender` — [Base bridge spec](https://docs.base.org/specifications/base-protocol/bridging/base-solana-bridge); `Bridge.getPredictedTwinAddress(Pubkey)` and `Twin.execute` restricted to the Bridge — [Bridge.sol](https://github.com/base/bridge/blob/main/base/src/Bridge.sol), [Twin.sol](https://github.com/base/bridge/blob/main/base/src/Twin.sol)
- Base exposes Ethereum L1 block data on-chain: the L1Block predeploy `0x4200000000000000000000000000000000000015` returned L1 block number 26,473,695 and its hash; the EIP-4788 beacon-roots contract has code on Base — on-chain read; [L1Block on Basescan](https://basescan.org/address/0x4200000000000000000000000000000000000015)
- RISC Zero Steel 2.0 gives contracts verifiable access to any storage slot or balance since Dencun and pairs with the R0-Helios light client supporting Ethereum L1 and the OP Stack — [RISC Zero: Introducing Steel 2.0](https://risczero.com/blog/introducing-steel-2.0)
- An Across-maintained fork of SP1 Helios proves source-chain storage slots in addition to consensus transitions — [across-protocol/sp1-helios (mirror)](https://gh.r-mj.com/across-protocol/sp1-helios)
- Backed uses Chainlink Proof of Reserve for its tokenized assets, updated daily or on a 10% reserve change — [Backed: Chainlink PoR is now active](https://backed.fi/news-updates/chainlink-proof-of-reserve-is-now-active); PoR feeds are read like any data feed, and Chainlink notes self-reported reserve data is the issuer's responsibility — [Chainlink PoR docs](https://docs.chain.link/data-feeds/proof-of-reserve)

### Inferences
- Comparison of read mechanisms for "R holds N of mint M on Solana" as seen from Base:
  - Wormhole Queries `sol_account`: proves the token account's data at a slot under the Guardian set's signatures; a Base contract verifies signatures and parses the Token-2022 account (mint, owner, amount). Strongest practical proof of holdings. Blocked by the constraint "no sign-ups / API keys"; pricing not published. Effort about 1 week if access is granted.
  - Base-Solana bridge call from the user's Solana wallet: proves control of Solana address R (the Twin for R called Stokd's registry and named Base wallet W), under the bridge's validator set. Does not prove balance. Useful to bind R to W without trusting Stokd. Needs the user's Solana key to sign and pay a small SOL fee.
  - LayerZero lzRead: not usable for Solana; usable to read `balanceOf` of an Ondo token on Ethereum/BNB from Base, paying a LayerZero fee per read (amount not found), trusting the chosen DVNs.
  - Chainlink CCIP: transports messages, does not read state; would need a custom Solana program to send balances. CRE could run a "read Solana, write Base" workflow but needs onboarding; neither fits the constraints.
  - L1 storage proof via L1Block (hand-rolled MPT verifier or Steel): trust-minimised for Ethereum-held assets only (Ondo on Ethereum), inherits Base's L1 derivation; useless for Solana or BNB holdings; 1 to 2 weeks on its own.
  - zk light client for Solana on Base: none found in production.
- Practical middle ground for the hackathon: a small set of independent attester keys (for example Stokd backend plus a second operator) each posting the same delivery attestation, with every field re-checkable on Solana by anyone. This is an optimistic/oracle model; it should be labelled as such in the UI.
- Proof of Reserve covers a different question (is the xStock backed by real shares) and is the issuer's claim relayed by Chainlink; it complements but does not replace proof that a given wallet holds the token.

### Gaps
- Wormhole Queries: per-query price, current beta status, and the address of the query-response verifier on Base were not found in the pages fetched.
- LayerZero's read-channel table is rendered dynamically and could not be read; "Solana is not an lzRead data chain" is based on the two static lists above, not an explicit statement.
- Hyperlane: found no documentation confirming reads of Solana account state from Base (only messaging and warp routes).
- CCIP per-message fee for Solana -> Base and CRE pricing/access terms were not found.
- No source found describing an existing production Solana light client or zk proof verifier for Solana state on Base.

---

## 4. Bringing the asset itself to Base

### Takeaway
Neither Backed xStocks nor Ondo stock tokens are issued on or bridgeable to Base through their official bridges. The Base-Solana bridge can in principle carry an xStock to Base as a permissionlessly deployed wrapped ERC-20 (the factory has no access control and the Solana program accepts Token-2022 mints), and xStocks' transfer hook is unset, but this path is untested for xStocks, loses the scaled-UI multiplier that xStocks use for corporate actions, leaves the locked tokens subject to Backed's freeze/pause/permanent-delegate powers, and creates an unofficial wrapped security with no liquidity.

### Cited Findings
Base-Solana bridge: what it is
- Launched 4 December 2025; described as secured by Chainlink CCIP and Coinbase, with Coinbase and Chainlink node operators independently verifying all messages — [The Block](https://www.theblock.co/post/381437/coinbase-ethereum-l2-base-bridge-solana)
- Base mainnet addresses: Bridge `0x3eff766C76a1be2Ce1aCF2B69c78bCae257D5188`, BridgeValidator `0xAF24c1c24Ff3BF1e6D882518120fC25442d6794B`, CrossChainERC20Factory `0xDD56781d0509650f8C2981231B6C917f2d5d7dF2`, SOL (ERC-20) `0x311935Cd80B76769bF2ecC9D8Ab7635b2139cf82`. Solana mainnet: Bridge program `HNCne2FkVaNghhjKXapxJzPaBvAKDG1Ge3gqhZyfVWLM`, Base Relayer program `g1et5VenhfJHJwsdJsDbxWZuotD5H4iELNG61kS4fb9` — [Base docs: Base-Solana bridge](https://docs.base.org/base-chain/network-information/base-solana-bridge), [base/bridge solana README](https://github.com/base/bridge/blob/main/solana/README.md)
- On-chain reads: all four Base addresses have code; factory `BEACON()` = `0xdDc41fdA4B758728d07F4686DbE7D1C75C6b2552`; Bridge `paused()` = false; BridgeValidator `getBaseThreshold()` = 2, `getBaseValidatorCount()` = 2, `partnerValidatorThreshold()` = 3, `PARTNER_VALIDATORS()` = `0x50Ea62F44f44C17d48390cc9fd235dac8E5e127a`, `nextNonce()` = 4,817 (total Solana -> Base messages registered so far); wrapped SOL total supply about 336,740 SOL — on-chain read; [BridgeValidator on Basescan](https://basescan.org/address/0xAF24c1c24Ff3BF1e6D882518120fC25442d6794B)
- The docs' code sample uses a different factory address, `0x58207331CBF8Af87BB6453b610E6579D9878e4EA`; that address has no code on Base mainnet (on-chain read), so it must not be used — [Base bridge spec](https://docs.base.org/specifications/base-protocol/bridging/base-solana-bridge)
- Solana -> Base: tokens are locked in a Solana vault, validators pre-approve the message, then it is executed on Base, minting the ERC-20 and running any attached call; an optional relayer pays Base gas if the user adds `PayForRelay` to the Solana transaction. Base -> Solana: burn on Base via `bridgeToken`, validators post a root roughly every 300 finalized Base blocks, then the user proves and finalizes on Solana — [Base docs: Base-Solana bridge](https://docs.base.org/base-chain/network-information/base-solana-bridge); the repo README says to wait about 15 minutes for the root before prove + finalize — [base/bridge README](https://github.com/base/bridge)
- BridgeValidator is described in source as "a validator contract to be used during the Stage 0 phase of Base Bridge", likely to be replaced later; it requires Base validator signatures plus a partner-validator threshold (max 5) on each batch — [BridgeValidator.sol](https://github.com/base/bridge/blob/main/base/src/BridgeValidator.sol)
- `Bridge.relayMessages` has no caller restriction: anyone can execute a message once its hash is pre-validated — [Bridge.sol](https://github.com/base/bridge/blob/main/base/src/Bridge.sol)
- Four Cantina audit reports are in the repo — [base/bridge audits](https://github.com/base/bridge/tree/main/audits)

How a wrapped token gets created
- `CrossChainERC20Factory.deploy(bytes32 remoteToken, string name, string symbol, uint8 decimals)` is `external` with no access control (only native SOL is excluded); it deploys a beacon proxy with CREATE2 salt `keccak256(abi.encode(remoteToken, name, symbol, decimals))`, sets `isCrossChainErc20[token] = true` and emits `CrossChainERC20Created(localToken, remoteToken, deployer)` — [CrossChainERC20Factory.sol](https://github.com/base/bridge/blob/main/base/src/CrossChainERC20Factory.sol)
- Docs flow for custom SPL tokens: convert the mint to bytes32, call `deploy` on the factory with name, symbol and decimals, then bridge with the `bridge_spl` instruction — [Base quickstart: Base-Solana bridge](https://docs.base.org/base-chain/quickstart/base-solana-bridge)
- On Base, minting checks `isCrossChainErc20(localToken)` and `CrossChainERC20(localToken).remoteToken() == transfer.remoteToken`, then mints `remoteAmount` 1:1 (no decimal scaling for Solana-native tokens) — [TokenLib.sol](https://github.com/base/bridge/blob/main/base/src/libraries/TokenLib.sol)

Token-2022 handling
- The Solana `bridge_spl` instruction types the mint, token accounts and token program with `anchor_spl::token_interface` (`InterfaceAccount<Mint>`, `Interface<TokenInterface>`), which accepts both SPL Token and Token-2022; the vault is a PDA seeded by `[TOKEN_VAULT_SEED, mint, remote_token]`; the transfer is a plain `transfer_checked` CPI with no remaining accounts; the recorded amount is the vault's net balance increase "in case the token has transfer fees" — [bridge_spl.rs (accounts)](https://github.com/base/bridge/blob/main/solana/programs/bridge/src/solana_to_base/instructions/bridge_spl.rs), [bridge_spl.rs (logic)](https://github.com/base/bridge/blob/main/solana/programs/bridge/src/solana_to_base/internal/bridge_spl.rs)
- Neither the Base docs pages nor the repo READMEs mention Token-2022, transfer hooks or other extensions — [Base docs](https://docs.base.org/base-chain/network-information/base-solana-bridge), [base/bridge README](https://github.com/base/bridge)
- xStock mints on Solana (read for TSLAx `XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB` and NVDAx `Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh`): owner program Token-2022 (`TokenzQd…`), 8 decimals, extensions: metadataPointer, tokenMetadata, permanentDelegate (`5aMNNLQJ…HFvEq`), defaultAccountState = initialized, scaledUiAmountConfig, pausableConfig (not paused), confidentialTransferMint, transferHook with `programId: null`; freeze authority set — Solana RPC `getAccountInfo` (jsonParsed); [TSLAx on Solscan](https://solscan.io/token/XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB), [NVDAx on Solscan](https://solscan.io/token/Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh)
- NVDAx `scaledUiAmountConfig`: multiplier 1.0009180758490996, newMultiplier 1.001701196801074 effective at 1789000200 (about 10 Sep 2026); TSLAx multiplier is 1 — Solana RPC read; [NVDAx on Solscan](https://solscan.io/token/Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh)
- bytes32 forms for the factory: TSLAx = `0x07e83582411fea1482f0994b80aa512a97c94f25df283bec5a67a381fc862b4a`, NVDAx = `0x07e8a50e140fda5791f4566a957fd3ae3f873e6a3466ffc13d79119dfa9ab50a` — computed by base58-decoding the mint addresses above

Official cross-chain routes of the issuers
- Backed's xBridge is built on Chainlink CCIP, launched in pilot between Ethereum and Solana and later extended to Hyperliquid; it preserves corporate-action handling (multiplier on Ethereum, Token-2022 rebasing on Solana) — [Chainlink Today: xBridge](https://chainlinktoday.com/backed-partners-with-chainlink-to-launch-ccip-powered-xbridge-for-xstocks/), [Crypto Briefing: Hyperliquid](https://cryptobriefing.com/hyperliquid-xstocks-chainlink-ccip-integration/)
- The public CCIP directory API (281 mainnet tokens) contains no token whose symbol or metadata matches xStock/Backed/TSLAx/NVDAx, on Base or anywhere — live read of [CCIP directory API: tokens](https://docs.chain.link/api/ccip/v1/tokens?environment=mainnet)
- A secondary report lists xStocks networks as Solana, Ethereum, BNB Chain, Mantle, TON, Ink, X Layer, Arbitrum, Tron and Optimism; Base is not among them — search result summary, likely [Finance Magnates](https://www.financemagnates.com/fintech/krakens-xstocks-backing-assets-top-800-million-as-holders-pass-300000/) (attribution of the list to this article is not confirmed)
- Ondo Stocks bridge with LayerZero V2 OFT (burn/mint) across Ethereum, BSC, HyperEVM and Robinhood Chain; Base is not listed; DVNs are Canary, LayerZero Labs and an Ondo DVN; rate limit about $450,000 per asset per direction per 24h — [Ondo docs: Ondo Bridge](https://docs.ondo.finance/tools/ondo-bridge); an Ondo blog post announces expansion of the bridge to Solana — [Ondo blog](https://blog.ondo.finance/expanding-institutional-grade-rwa-bridging-to-solana-with-ondo-bridge) (conflicts with the docs page, which does not list Solana for Ondo Stocks)
- Context: Base now has native tokenized stocks issued by Coinbase on the B20 standard (precompile-based ERC-20 extension); permissionless to hold and trade, KYC only for mint/redeem by Authorized Participants, limited to eligible non-US jurisdictions; dividends handled by a UI multiplier (ERC-8056 `updateUIMultiplier`); Onchain Registry `0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD`; Chainlink total-return feeds on Base for AAPL, AMZN, GOOGL, META, MSFT, MSTR, NVDA, SNDK, SPCX, TSLA (for example AAPL `0x787f13dEa48Db0897CbCDD985de77809D837F988`, TSLA `0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4`); a public no-key API lists tokens — [Base docs: tokenized stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base); a search summary gave the launch announcement date as 25 August 2026 (date not confirmed on a page read in full) — coverage: [Decrypt](https://decrypt.co/376393), [The Defiant](https://thedefiant.io/news/defi/coinbase-launches-tokenized-stocks-on-base)

### Inferences
- Exact path to put an xStock on Base with the Base-Solana bridge: (1) anyone calls `factory.deploy(mintBytes32, "Tesla xStock (bridged)", "TSLAx", 8)` on Base (decimals must equal the mint's 8 because amounts are minted 1:1); (2) the holder's Solana wallet signs `bridge_spl(to = Base wallet, remote_token = wrapper address, amount)`, optionally with `PayForRelay`; (3) validators register the message; anyone calls `relayMessages`; the wrapper mints to the Base wallet. After that, `balanceOf` on Base is a native, contract-readable proof of holdings backed by a publicly checkable vault PDA on Solana.
- It is technically plausible for xStocks because the transfer hook program id is null (so the plain `transfer_checked` needs no extra accounts) and default account state is initialized (so the vault account is usable). This is a reading of source and mint state, not a tested result.
- Reasons not to make it the core design: (a) ScaledUiAmount is not mirrored, so the Base wrapper tracks raw units and will drift from the "share count" users see on Solana as Backed updates the multiplier (already 1.0017 on NVDAx); the UI would have to multiply by the Solana multiplier; (b) Backed's permanent delegate, pause and freeze authorities apply to the vault, so wrapped holders carry issuer-action risk on pooled collateral; (c) the wrapper is not recognised by Backed, has no liquidity on Base, and exit takes about 15 minutes plus prove/finalize on Solana; (d) anyone can deploy look-alike wrappers (salt includes name and symbol), so Stokd must pin one address; (e) security rests on 2 Base validators plus 3 partner signatures in a "Stage 0" validator contract with about 4,800 messages of history; (f) distributing a wrapped tokenized security may breach issuer terms or securities rules (not researched in depth); (g) the user's Solana key must sign, so it only works if the app controls or can prompt that key.
- A Stokd-run custodial wrapper (Stokd vault on Solana, Stokd-minted ERC-20 on Base) is strictly worse: same regulatory exposure plus Stokd custody risk and no external verification.
- For tickers that Coinbase issues natively on Base (B20), no cross-chain proof is needed; the Relay route matters only for tickers without Base liquidity. The B20 Chainlink feeds could serve as an on-chain reference price in receipts for overlapping tickers.

### Gaps
- Bridging an xStock through the Base-Solana bridge was not tested (no transactions allowed); whether a wrapper for any xStock mint already exists on Base could not be checked (public RPC log-range limits; Blockscout API blocked).
- Identity and size of the partner validator set behind `PARTNER_VALIDATORS` not read; "Chainlink node operators" is from press coverage.
- Solana -> Base latency and the SOL gas fee charged by `pay_for_gas` / `PayForRelay` were not found in docs.
- L2BEAT's page for the bridge redirected to another domain and was not read.
- Backed's and Ondo's terms on third-party wrapping, and the legal position of offering a wrapped tokenized stock, were not researched.
- Official xStocks network list and contract addresses were not retrieved from a first-party Backed/xStocks page; the "no Base" conclusion rests on the CCIP directory read, press coverage and one secondary list.
- Whether Ondo stock tokens are live on Solana via the Ondo Bridge is contradictory between Ondo's docs page and its blog.

---

## 5. ERC-7683 / intent settlement records on Base

### Takeaway
Relay does not put any fill or settlement record on Base: the only Base-side artefacts are the depository's deposit event and, later, the allocator-signed withdrawal by the solver; the deposit-to-fill link is attested on Relay Chain. ERC-7683 itself explicitly leaves settlement verification out of scope, so adopting it would not add a verifiable origin-side fill record.

### Cited Findings
- Relay: Oracle verification of deposits and fills is submitted to the Relay Chain, with no gas spent on origin or destination chains; attestations are visible on the Relay Chain explorer — [Relay docs: oracle](https://docs.relay.link/references/protocol/components/oracle), [for apps](https://docs.relay.link/references/protocol/guides/for-apps)
- Relay's Base depository emits only `RelayNativeDeposit`, `RelayErc20Deposit` and `RelayCallExecuted(bytes32 id, Call call)` (the latter for allocator-signed withdrawals) — [RelayDepository.sol](https://github.com/relayprotocol/relay-settlement/blob/main/contracts/depository-evm/src/RelayDepository.sol)
- The hub order address is derived from chainId, depositor, timestamp and depositId, and correlating an order means using the orderId to find the origin deposit, destination fill and Relay Chain attestation — [Relay docs: for apps](https://docs.relay.link/references/protocol/guides/for-apps)
- ERC-7683 (current text): "does not standardize or guarantee the security of the protocol that ultimately settles the order" and "does not require protocols to use a common escrow, settlement contract, or fill function" — [EIP-7683](https://eips.ethereum.org/EIPS/eip-7683)
- Across implements ERC-7683 through its `AcrossOriginSettler`, and its docs direct integrators to the `/deposit/status` API to verify a fill — [Across docs: ERC-7683](https://docs.across.to/guides/concepts/erc-7683)

### Inferences
- An indexer can link origin and destination for a Relay order by joining three public sources: `RelayErc20Deposit.id` on Base, the Relay status API (`inTxHashes`/`txHashes`), and the Relay Chain oracle attestation. A Base contract cannot do this join; it needs a posted attestation.
- The `RelayCallExecuted` withdrawal on Base (solver being paid out after a fill) is indirect evidence that Relay's allocator accepted the fill, but it is not keyed to the user's order in a way a contract can use, and solver balances are netted on the Hub.

### Gaps
- Found no statement in Relay's docs about ERC-7683 support either way.
- Did not confirm how Across's destination `FilledRelay` events and root bundles map back to origin deposits; not needed since Across does not serve the xStock route.

---

## 6. How comparable products present cross-chain or off-chain proof

### Takeaway
The established pattern on Base is "attestation + indexer + explorer link": Coinbase Verifications publishes EAS attestations that contracts look up through an indexer, and issuers of tokenized stocks pair tokens with Chainlink reference/Proof-of-Reserve feeds rather than per-user cross-chain proofs. No existing app issuing EAS purchase receipts for tokenized stocks was found, so this would be novel for the hackathon.

### Cited Findings
- Coinbase Verifications: EAS attestations on Base, resolver limits attesters, Coinbase Indexer returns the latest attestation UID per (recipient, schema) for contracts; OnchainKit offers a client helper — [coinbase/verifications](https://github.com/coinbase/verifications), [OnchainKit getAttestations](https://docs.base.org/onchainkit/identity/get-attestations)
- A tool service on Base writes an on-chain attestation tying a tool call, a hash of the response, the settlement transaction and the payer together (a receipt-style use of EAS) — [agent402: attest a settled call on Base](https://agent402.tools/tools/attest)
- Coinbase tokenized stocks on Base publish Chainlink total-return feeds and a NAV reference through a public API and an on-chain registry — [Base docs: tokenized stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)
- Backed publishes Chainlink Proof of Reserve feeds for its tokenized assets — [Backed](https://backed.fi/news-updates/chainlink-proof-of-reserve-is-now-active); DefiLlama lists an xStock with "Chainlink Proof of Reserve + The Network Firm" as attestation provider — [DefiLlama ORCLx](https://defillama.com/rwa/asset/orclx)
- Relay and Across expose order status through APIs and explorers rather than on-chain proofs on the origin chain — [Relay status API](https://docs.relay.link/references/api/get-intents-status-v3), [Across docs](https://docs.across.to/guides/concepts/erc-7683)

### Inferences
- A receipt page that shows four independently clickable artefacts (Basescan payment tx, base.easscan.org attestation, Solscan delivery tx, live Solana balance) with a plain statement of who is trusted for each link matches how the ecosystem already presents such proofs, and is honest about the trust model.

### Gaps
- Did not find a named consumer app that shows per-purchase cross-chain proof to users via EAS; the comparison set is therefore thin.

---

## 7. Recommendation: ranked designs and the best two-week build

### Takeaway
Build a payment router that attests in the same transaction (trustless payment leg on Base) plus a Stokd-signed delivery attestation that references it and carries the Solana signature (oracle-trusted delivery leg, fully re-checkable), both on EAS with a resolver that indexes receipts for other contracts. Treat bridging the token to Base through the Base-Solana bridge as an optional, clearly labelled experiment after one small real test, not as the core.

### Cited Findings
- All building blocks are live on Base mainnet with no sign-up: EAS predeploys ([eas-contracts README](https://github.com/ethereum-attestation-service/eas-contracts#base)), Relay depository with a `depositor` parameter ([RelayDepository.sol](https://github.com/relayprotocol/relay-settlement/blob/main/contracts/depository-evm/src/RelayDepository.sol)), Base Account batching ([Base docs](https://docs.base.org/base-account/improve-ux/batch-transactions)), Relay status API without a key ([Relay API](https://docs.relay.link/references/api/get-intents-status-v3))
- Measured attestation cost about $0.0064 for 608 bytes at 0.006 gwei and ETH at $1,712 — on-chain estimate against [EAS on Base](https://basescan.org/address/0x4200000000000000000000000000000000000021)
- xStocks express share counts through a Token-2022 scaled-UI multiplier (NVDAx currently 1.0017) — Solana RPC read; [NVDAx on Solscan](https://solscan.io/token/Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh)

### Inferences
Ranked comparison (simplest to most trust-minimised). Costs are Base gas at today's price.

| # | Design | What it proves on Base | Who must be trusted | Cost per purchase on Base | Effort | Meets constraints |
|---|---|---|---|---|---|---|
| 0 | Today: direct deposit to Relay + backend DB | W sent X USDC to the Relay depository with order id O at T (`RelayErc20Deposit`) | Stokd DB and Relay API for stock, shares, delivery | none extra | done | yes |
| 1 | Off-chain EAS attestation signed by Stokd (optionally timestamped) | Nothing contract-readable; a signed claim | Stokd key | 0 (optional on-chain timestamp, gas not measured) | 1 day | yes, but not composable |
| 2 | On-chain EAS attestation by Stokd key after delivery | Stokd claims "W bought N of S for X at T, Solana sig Z"; readable by contracts | Stokd key (all fields re-checkable off-chain) | about $0.006 | 2 days | yes |
| 3 | Router + in-transaction attestation (attester = router, resolver-gated) + Stokd delivery attestation with refUID | Payment leg trustless: W paid X USDC into the real depository under O, declaring S, N(min), R, at T. Delivery leg: Stokd claim with Solana sig | Base only for payment; Stokd key for delivery | about $0.015 (two attestations + router) | 5 to 7 days | yes |
| 3b | Same + soulbound ERC-1155 receipt | Same, visible in wallets | same | + about $0.002 | + 1 day | yes |
| 4 | Design 3 + k-of-n independent delivery attesters | Delivery claim needs collusion of k keys | k of n attesters | + $0.006 per extra attester | + 2 days | yes |
| 5 | Design 3 + user's Solana wallet calls Base via Base-Solana bridge Twin to bind R to W | Control of Solana address R by W, under bridge validators (2 Base + 3 partner) | bridge validators | Solana fee + bridge gas fee (not found) | + 3 to 4 days | yes if app can sign with the Solana key |
| 6 | Wormhole Queries `sol_account` verified by a Base contract | R's token account holds amount A of mint M at slot s (holdings, not just delivery) | Wormhole Guardians (13 of 19 quorum is the usual figure; not re-verified here) | verification gas, likely a few cents; query fee unknown | 1 week | no: API key required |
| 7 | Bridge the xStock to Base (wrapped ERC-20 via CrossChainERC20Factory) | `balanceOf(W)` on Base, backed by a public Solana vault | bridge validators, Backed's issuer controls over the vault | Solana fee + bridge gas; Base relay gas if self-relayed | 1 week + legal/product risk | technically yes; untested for xStocks |
| 8 | L1 storage proof (L1Block / Steel) for Ondo on Ethereum | Balance slot of R in the Ondo token at an L1 block | Base's L1 derivation only | a few hundred thousand gas | 1 to 2 weeks, Ethereum assets only | yes, but not for Solana |

Recommended two-week build (design 3, with 3b and 5/7 as stretch goals)

Contracts (Solidity/Foundry, Base mainnet):
1. `StokdRouter`:
   - `buy(BuyParams p, bytes quoteSig)` and `buyWithPermit(...)` (EIP-2612 permit for EOAs).
   - Checks `quoteSig` from `QUOTE_SIGNER` over `(orderId, buyer, ticker, assetId, usdcAmount, minSharesOut, destChainId, destToken, destRecipient, expiry)`.
   - `USDC.transferFrom(msg.sender, this, amount)`; `USDC.approve(DEPOSITORY, amount)`; `IRelayDepository(0x4cd00e387622c35bddb9b4c962c136462338bc31).depositErc20(msg.sender, USDC, amount, orderId)`.
   - Emits `Purchase(address indexed buyer, bytes32 indexed orderId, bytes32 indexed assetId, string ticker, uint256 usdcIn, uint256 minSharesOut, uint256 destChainId, bytes32 destToken, bytes32 destRecipient)`.
   - Calls `EAS.attest` on the Purchase schema with `recipient = msg.sender`; returns the UID.
   - Constants: EAS `0x4200000000000000000000000000000000000021`, USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`.
2. `StokdReceiptResolver` (extends `SchemaResolver`), used by both schemas:
   - Purchase schema: require `attestation.attester == router`; store `purchaseUid[orderId]`; append to `purchasesOf[buyer]`.
   - Delivery schema: require `isDeliveryAttester[attestation.attester]`; require `refUID` is a Purchase attestation with the same `orderId` and no prior delivery; store `deliveryUid[orderId]`.
   - Views for other Base contracts: `getReceipt(orderId)`, `purchasesOf(wallet)`, `isDelivered(orderId)`.
3. Register both schemas with `SchemaRegistry.register(schema, resolver, revocable)` at `0x4200000000000000000000000000000000000020`.

Schema A, Purchase (attester = router contract; `revocable = false`; `recipient` = buyer; time comes from the attestation's own `time` field):
```
bytes32 orderId, address buyer, address payToken, uint256 payAmount, string ticker, bytes32 assetId, uint256 minSharesOut, uint8 shareDecimals, uint256 destChainId, bytes32 destToken, bytes32 destRecipient, address depository
```
- `orderId`: Relay `protocol.v2.orderId` (same value as `RelayErc20Deposit.id`).
- `assetId`: keccak256 of a canonical asset string such as `"xstocks:solana:XsDoVf…zoB"`.
- `destChainId`: Relay's chain id (Solana = 792703809); `destToken`/`destRecipient`: 32-byte Solana pubkeys (left-pad 20-byte EVM addresses for Ondo on EVM chains).

Schema B, Delivery (attester = Stokd delivery key or multisig; `revocable = true`; `refUID` = Purchase UID; `recipient` = buyer):
```
bytes32 orderId, uint8 status, bytes destTxId, uint256 destChainId, bytes32 destToken, bytes32 destRecipient, uint256 rawAmountDelivered, uint8 shareDecimals, uint256 uiMultiplierE18, uint64 destSlot, uint64 destBlockTime, bytes32 relayRequestId
```
- `status`: 1 = delivered, 2 = refunded on Base.
- `destTxId`: 64-byte Solana signature (or 32-byte EVM tx hash).
- `uiMultiplierE18`: the mint's scaled-UI multiplier at delivery so "shares" = raw x multiplier is reproducible.
- `relayRequestId`: Relay request id if it is 32-byte hex, else zero.

Optional Schema C, Holding snapshot (attester = Stokd key; revocable; set `expirationTime` to about 24h so stale proofs expire):
```
bytes32 destRecipient, bytes32 destToken, uint256 destChainId, uint256 rawBalance, uint256 uiMultiplierE18, uint64 slot, uint64 observedAt
```

Backend (Node/TypeScript, viem):
- Quote: call Relay, read `protocol.v2.orderId` and `paymentDetails`, sign the quote struct with `QUOTE_SIGNER`, return router calldata.
- Client: EOA signs a USDC permit and sends `buyWithPermit`; Base Account uses `wallet_sendCalls` with `[approve, buy]` and `atomicRequired: true`.
- Watcher: poll `GET /intents/status/v3` by requestId until `success` or `refund`; on success fetch the Solana transaction, confirm it is finalized and that the token-balance change for `destRecipient`/`destToken` matches, read the mint's multiplier, then send the Delivery attestation (about $0.006 of Base gas paid by the attester key).
- Receipt page: links to Basescan (payment tx), `base.easscan.org/attestation/view/<uid>` for both attestations, Solscan (delivery tx), live Solana balance, and one line stating the trust model for each link.

Suggested schedule:
- Days 1 to 3: router, resolver, schemas, Foundry fork tests against Base mainnet state.
- Days 4 to 5: backend quote signing, watcher, delivery attester.
- Days 6 to 8: client flows (permit path, `wallet_sendCalls` path), receipt page.
- Day 9: one small real mainnet purchase end to end, to confirm Relay fills a router-originated deposit.
- Days 10 to 14: polish, optional soulbound receipt, optional Twin binding or a single-ticker "bring to Base" demo if a small real bridge test passes.

What to say plainly in the product: payment, wallet, amount, time and intended stock are proven by Base itself; delivery and share count are attested by Stokd and can be re-checked by anyone on Solana with the included signature; current holdings are provable on Solana directly, and on Base only through a dated attestation (or a bridged token if that experiment is shipped).

### Gaps
- The router-to-Relay path must be confirmed with one real mainnet order before committing (see section 2 gaps).
- Router gas and total per-purchase cost are estimates apart from the measured attestation and schema-registration numbers.
- Guardian quorum figure for Wormhole in the table is from general knowledge, not from a page fetched in this research.
- Legal review of receipts' wording and of any bridged-token feature was out of scope.
