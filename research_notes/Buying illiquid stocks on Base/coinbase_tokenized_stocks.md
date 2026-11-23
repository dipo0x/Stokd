# Coinbase Tokenized Stocks on Base: mechanics and every acquisition route for a self-custody wallet

Research date: 22 November 2026. Base mainnet (chain 8453) only. All live-data numbers below were measured on 22 Nov 2026 from public, key-less endpoints (Coinbase Tokenized Stocks API, Base public RPC, Chainlink feed directory, DexScreener). "Verified" items carry a URL; anything reasoned from them is under Inferences.

Headline for the report writer: the reason most of the list cannot be bought is not "no AMM pool", it is "no tokens exist". Of 415 listed tokens, 325 have a total supply of zero (never minted). Tokens come into existence only when a KYC'd institutional Authorised Participant places a creation order. There is no public or partner mint, redeem, RFQ or trading API. Secondary transfers are permissionless (blocklist only, no allowlist), so the only retail route is a secondary acquisition from someone who already holds the token.

---

## 1. When and how did Coinbase launch tokenized stocks; who can buy them; can they be withdrawn to self-custody?

### Takeaway
Launched 24 Aug 2026 on Base with four tickers (NVDAc, METAc, AAPLc, GOOGLc), issued under ADGM law by Coinbase Onchain SPV Ltd and offered under Regulation S to non-US persons only. The tokens are self-custody-native ERC-20-compatible "B20" tokens that are not admitted to any centralised venue, so there is no "withdrawal" step: non-AP buyers acquire them on DEXs or peer to peer.

### Cited Findings
- Launch date was Monday 24 Aug 2026, first batch Apple, Nvidia, Meta, Alphabet; "available to eligible investors outside the U.S."; "Investors can hold the tokens in self-custody wallets"; per Coinbase tokens "can move between wallets without a whitelist"; "Institutional market makers buy the shares"; shares held "1:1 with Alpaca, a regulated broker and custodian"; "more stocks will follow the initial batch". — [CoinDesk, 24 Aug 2026](https://www.coindesk.com/business/2026/08/24/coinbase-debuts-tokenized-stocks-on-base-network-joining-race-to-bring-equities-on-blockchain)
- Galaxy Research (28 Aug 2026): tokens built on the B20 standard; about $7.5m supply across the four at that date; contracts already existed for 13 stocks; issuer is Coinbase Onchain SPV Ltd (ADGM SPV); tokens "not accessible to Americans" but reachable via Uniswap or Aerodrome front ends; no evidence the underlying companies consented ("third-party issuer" tokens). — [Galaxy Research](https://www.galaxy.com/insights/research/coinbase-tokenized-stocks-base-third-party-issuer-sec-innovation-exemption)
- Second batch announced by Base on 4 Sep 2026: AMZNc, MSFTc, MSTRc, SNDKc, SPCXc, TSLAc. — [crypto.news](https://crypto.news/coinbase-adds-six-tokenized-stocks-after-228m-debut/) (secondary source; API first_mint_date for six tokens is 2026-09-03, consistent — [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500))
- First-mint waves visible in the API (count of tokens by first_mint_date): 12 Aug (4), 3 Sep (6), 24 Sep (9), 28 Sep (10), 29 Sep (9), 6 Oct (1), 9 Oct (19), 23 Oct (7), 26 Oct (6), 10 Nov (1), 16 Nov (1), 17 Nov (14), 18 Nov (2), 19 Nov (1: ANTc). Total 90 tokens ever minted. — [Coinbase API, fetched 22 Nov 2026](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Official eligibility statement: "Coinbase tokenized stocks are only available to persons in eligible jurisdictions outside of the U.S." — [Base docs, List Tokenized Stocks](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks)
- Prospectus (ANTc, approved by ADGM FSRA 18 Nov 2026; one prospectus per token, same structure): any acquirer is deemed to represent they are "(i) not a U.S. Person; (ii) located outside the U.S.; and (iii) not acquiring the Securities for the account or benefit of any U.S. Person" (Regulation S). Also barred: sanctioned persons, comprehensively sanctioned countries, FATF "call for action" jurisdictions, and "any jurisdiction where such activity would be unlawful". No positive list of eligible countries is given. — [ANTc prospectus, ADGM](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Prospectus: "The Securities are not admitted to trading on any stock exchange, multilateral trading facility, organised trading facility, or other centralised trading venue (whether in the ADGM or elsewhere)." — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Prospectus: "Persons other than Authorised Participants do not participate in the Offer and may not place creation orders... Such persons may acquire Securities only in DeFi Markets or otherwise on Blockchain Networks through secondary acquisitions from Authorised Participants or other Holders and will hold them as Unvested Holders unless and until they satisfy the Vesting Conditions." "Wallet" is defined as "A self-custodial digital wallet". — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Structure per prospectus: Issuer and trustee = Coinbase Onchain SPV Ltd (Al Sila Tower, ADGM); Tokenisation Entity, CSD and Reporting Entity = Onchain Marketplace Ltd (OML), an affiliate; Custodian and Broker = Alpaca Securities LLC (SEC-registered broker-dealer); auditor Deloitte & Touche (M.E.). The securities are "Certificates representing certain Financial Instruments" under ADGM FSMR. — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Aave V4 on Base accepts AAPLc, AMZNc, GOOGLc, METAc, MSFTc, NVDAc, TSLAc as collateral-only assets to borrow USDC (25 Sep 2026). — [Aave blog](https://aave.com/blog/coinbase-tokenized-stocks)
- Base says weekly tokenized-stock volume on Base passed $1bn less than three months after launch (attributed to Jesse Pollak). — [Cryptopolitan](https://www.cryptopolitan.com/base-stock-tokens-1b-weekly-three-months/) (page returned 403 to me; figure taken from the search snippet, treat as secondary)

### Inferences
- Because the tokens are not listed on any centralised venue and the prospectus defines the holder's wallet as self-custodial, there is no Coinbase-exchange order book for them. Any in-app purchase by a Coinbase or Base-app user must be a DEX swap executed onchain, which is the same route a third-party app has. "Withdraw to self-custody" is therefore not a separate step; the token already lives in a wallet.
- The US exclusion is contractual plus front-end geo-blocking, not an onchain allowlist (see section 3). A third-party app serving these tokens is expected to apply the jurisdiction restrictions itself ("Integrators are responsible for applying applicable restrictions" — [Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)).

### Gaps
- I could not open coinbase.com/tokenize (HTTP 403 to automated fetch) or find a Coinbase Help Centre article, so I have no first-party list of eligible countries and no first-party description of the purchase flow inside the Coinbase app or Base app. Press says only "eligible jurisdictions outside the US".
- Whether Coinbase's retail app shows all 415 tickers or only the minted ones is unverified.

---

## 2. Mint and redeem: who are the Authorised Participants and market makers; is there any public or partner API; any plans to open it?

### Takeaway
Creation is the sole way tokens come into existence and is restricted to Authorised Participants (APs): institutional entities that are ADGM "Professional Clients or Market Counterparties", individually approved by the issuer under an AP Agreement. No AP or market maker is named anywhere public. There is no public mint, redeem, RFQ or trading API; the only public API is explicitly read-only reference data. I found no stated plan to open creation to others.

### Cited Findings
- "Creation by Authorised Participants is the sole means through which Securities may come into circulation." APs must "(i) meet the definition of either a Professional Client or Market Counterparty, and (ii) be approved and engaged by the Issuer". — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Creation process: an AP "may submit a creation order to the Tokenisation Entity... The order is settled either (i) in cash, (ii) in USDC, or (iii) in kind... The Issuer takes delivery of the Underlying in each case prior to creating the corresponding Securities... The Tokenisation Entity creates the Securities on behalf of the Issuer directly to the self-custodial wallet of the Authorised Participant from which a creation order was received." — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- No minimum or maximum creation size under the AP Agreement, but "the Tokenisation Entity may limit the number of Securities that can be created in a 24-hour period for security and risk management purposes." Securities "are typically created or redeemed by Authorised Participants in large blocks." Fractional creation is allowed. — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Fees: creation 0.01% of invested amount; redemption 0.05% of redemption amount; distribution fee 5.00% of gross dividends; US dividend withholding 30% for non-US holders before reinvestment. — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Redemption is open to APs and to "Vested Holders". Vesting Conditions "may include: (i) completion of all Compliance Procedures...; (ii) verification of a Holder's control of a Wallet; (iii) nomination of one or more bank accounts...; (iv) demonstration... that neither the Holder, nor any Wallet... is subject to any sanctions...; (v) such other conditions as may be specified". A Vested Holder also needs "a securities account or bank account to facilitate delivery of the Underlying or cash proceeds". Unvested holders (anyone who simply bought on a DEX) may "possess, transfer, and benefit from economic exposure" but cannot redeem, vote, or receive termination proceeds. — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- "Vesting" here means identity/eligibility status, not a time lock: "Vesting relates to a Holder's (i) eligibility to be registered as the Registered Owner of Securities in the Legal Register, and (ii) eligibility to exercise rights attaching to the Securities directly." — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Market making: APs "may engage in secondary market transactions... making them available to other persons, including retail investors, through DeFi Markets. They may also be engaged by DeFi Markets or Blockchain Networks to act as market makers or liquidity providers by buying and selling Securities from and to Holders on an OTC basis or through DeFi Markets. The Issuer has not entered into any formal market making or liquidity provider arrangement with any Authorised Participant". APs "are not obliged to secure a certain minimum level". — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Base docs: "Holding and trading on the secondary market is permissionless. KYC only happens during mint and redeem flows taken by Authorized Participants (APs)." "Minting and redeeming the underlying shares is a separate, restricted issuer flow, as it is restricted to APs." — [Base docs, List Tokenized Stocks](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks)
- Base engineering blog (27 Aug 2026): "minting and redeeming against the underlying shares remain restricted to KYC-onboarded Authorized Participants (APs)"; AP mint/redeem availability is a control that sits above the token, not enforced by B20. — [Base blog](https://base.org/blog/b20-tokenized-stocks-on-base)
- The only public API is read-only: "This API provides read-only reference data only; it does not provide trading, execution, issuance, minting, redemption, or custody functionality." Endpoints: `/`, `/chains`, `/total-supply/{address}`, `/metadata/{ticker}`, `/images/{symbol}`, `/prospectus/{ticker}`, `/prospectuses`, `/corporate-actions/{id}`. No key required. "Presence in the response does not imply trading availability or eligibility." — [Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)
- Onchain mint path (verified by reading transactions): the `/chains` endpoint lists a Token Supply Manager at `0xD1Ca4dAcdf3231011D175351f1f02D15C7c5664C` and a token factory at `0x4bA3E29E254F25E94E61C4c9d67b37027331534D` — [Coinbase API /chains](https://api.coinbase.com/v1/tokenized-stocks/chains). On ANTc, `hasRole(MINT_ROLE, TokenSupplyManager)` and `hasRole(BURN_ROLE, TokenSupplyManager)` both return true; it does not hold SEIZE, PAUSE, OPERATOR or DEFAULT_ADMIN — [Base RPC eth_call, 22 Nov 2026](https://mainnet.base.org). The Supply Manager is an EIP-1967 proxy (implementation `0x3f27d252526470a04d6222252e37b84580a4c6e3`).
- A real mint: tx `0x8b1304eb…901f` is a call from operator EOA `0x06fB2C28169d9f82d32339bc652B66558FabAbA8` to the Supply Manager, selector `0xf6411d91` = `create(address token, address to, uint256 amount, string id)`, minting 98 ANTc to `0xb5ef91ce939f2c390cff462bb231e74bb228deb4`. Logs: a Supply Manager event that the 4byte directory resolves to `AllowanceReplenished(address,address,uint256,uint256)`, then B20 `Transfer(0x0 → recipient)`, then Supply Manager `Created(address,address,uint256,string)`. — [Basescan tx](https://basescan.org/tx/0x8b1304eb05b2e5f2ede570ed5f2cd4c31bd2c92f87555758997f1b0e8f5c901f) (decoded by me over public RPC; event names are from signature lookup, not verified source)
- A real redemption: tx `0x0f2616ae…f52e` is a call from holder `0x751A5641a4267A02Fa0969da4Cb54470943A4D5e` to the Supply Manager, `redeem(address token, uint256 amount)` for 18 ANTc. Logs: `Transfer(holder → SupplyManager)`, `Transfer(SupplyManager → 0x0)`, and Supply Manager `Redeemed(address,address,uint256,uint256)`. — [Basescan tx](https://basescan.org/tx/0x0f2616ae1a114e9dcc82993829b10f6024fbb62ece829f22496f83d689adf52e) (same caveat)
- All 12 ANTc mints in the first ~9,000 blocks after first mint (19 Nov 2026) went to the single EOA `0xb5ef91ce…deb4` in round lots (1, 98, 230, 235, 248, 246, 244, 244 …), which then forwarded 250, 80 and 1,400 ANTc to three other addresses and now holds zero. — [Base RPC eth_getLogs](https://base-rpc.publicnode.com)

### Inferences
- The `create` call is sent by a Coinbase/OML operator key, not by the AP, after the offchain order settles. The onchain function is therefore not something a third party can call; an app cannot "mint on demand" even if it had USDC to pay with. The `AllowanceReplenished` event is consistent with the prospectus's 24-hour creation limit.
- `0xb5ef91ce…deb4` behaves like an AP or market-maker inventory wallet (single recipient of all creations, round lots, immediate forwarding). Its identity is not public.
- Becoming an AP requires institutional status and a bilateral agreement with the issuer, which is KYB by definition. It is outside the "no KYB, no monthly fee" constraint.
- Becoming a Vested Holder only unlocks redemption, never creation, so it does not help a buyer.
- Coinbase Developer Platform Swap/Trade APIs, Coinbase Prime and "Coinbase Tokenize" were not shown by any source to expose creation or RFQ for these tokens. A DEX-aggregator style swap API can only route to pools that exist, so it adds nothing for a token with no pool.

### Gaps
- No public source names any Authorised Participant or market maker. Press only says "institutional market makers".
- I did not find CDP Trade/Swap API documentation that mentions B20 stock tokens either way; unverified whether the CDP swap endpoints route them at all.
- The Supply Manager implementation source was not readable (Blockscout API blocked by Cloudflare; Basescan not queried), so access control on `redeem` (whether any Vested wallet or only allowlisted APs can call it) is unverified.
- No statement found from Coinbase, Base or Jesse Pollak about opening creation/redemption or adding an RFQ. "No plan found" is not the same as "no plan exists".

---

## 3. Transfer restrictions: freely transferable, or allowlisted / frozen / vesting-restricted?

### Takeaway
Freely transferable between any wallets today. Each stock token is a B20 native precompile (no bytecode, no per-token verified source) whose transfer and mint policy slots all point at one shared blocklist-style policy; arbitrary addresses pass the check. The issuer keeps blacklist, freeze-and-seize and pause powers, but nothing is paused and there is no allowlist. "Vesting" is a legal-register status, not an onchain lock.

### Cited Findings
- `eth_getCode` for ADBEc, ANTc and ORCLc returns `0xef` (precompile marker), and all EIP-1967 proxy slots are zero. `owner()` and `paused()` revert (not part of the interface). — [Base RPC](https://mainnet.base.org)
- "tokenized stocks are B20 native precompiles, not separately deployed contracts, so there is no per-asset contract and no per-address verified contract on Basescan (precompiles hold no bytecode)... Every token shares the same audited implementation." Audited by Base and Spearbit; Cantina and HackerOne bounties. — [Base docs, List Tokenized Stocks](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks)
- B20 shipped in the Beryl upgrade (Base mainnet, 25 Jun 2026 per Chainstack); later Cobalt and Denim upgrades changed seize, multiplier (ERC-8056) and executor-policy behaviour. — [Chainstack](https://chainstack.com/what-is-b20-base-token-standard/amp/), [Base docs llms index](https://docs.base.org/llms.txt)
- Policy bindings read onchain for ADBEc, ANTc, ORCLc and APPc (identical on all four): `TRANSFER_SENDER_POLICY` = 5, `TRANSFER_RECEIVER_POLICY` = 5, `TRANSFER_EXECUTOR_POLICY` = 5, `MINT_RECEIVER_POLICY` = 5, `SEIZE_EXEMPT_POLICY` = 129, `SEIZE_RECEIVER_POLICY` = 0 (always allow). — [Base RPC eth_call `policyId(bytes32)`](https://mainnet.base.org)
- Policy Registry (`0x8453000000000000000000000000000000000002`): policy 5 exists, admin `0xEC0F05C174e54FBf0Fe16ad930a8AFEbCe612812`; policy 129 exists, admin `0x38467bE00970af18076fd08F6b4Cf38Ba91572B1`. `isAuthorized(5, x)` returns true for unrelated addresses I tested (`0x…dEaD`, `0xd8dA6BF2…6045`, and others); same for policy 129. — [Base RPC](https://mainnet.base.org)
- Registry semantics: "BLOCKLIST: Account is authorized unless it is in the set. ALLOWLIST: Account is authorized only if it is in the set." — [base-std IPolicyRegistry.sol](https://github.com/base/base-std/blob/main/src/interfaces/IPolicyRegistry.sol)
- Pause state: `pausedFeatures()` is empty and `isPaused` is false for TRANSFER, MINT and BURN on all four tokens; the API's `paused_features` field is absent on all 415 records. Supply cap is `type(uint128).max` (no cap). — [Base RPC](https://mainnet.base.org), [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Roles available to the issuer: `MINT_ROLE`, `BURN_ROLE`, `SEIZE_ROLE` (`seizeWithMemo` moves tokens from a policy-flagged address), `PAUSE_ROLE` / `UNPAUSE_ROLE` (features TRANSFER, MINT, BURN, SEIZE pause independently), `METADATA_ROLE`, `OPERATOR_ROLE` (multiplier, announcements), `DEFAULT_ADMIN_ROLE` (`updatePolicy`, `updateSupplyCap`). No built-in timelock. — [B20 constants](https://docs.base.org/specifications/b20/reference/constants), [B20 roles and pause](https://docs.base.org/specifications/b20/concepts/roles-and-pause)
- Events: mint = `Transfer(from = address(0))`; burn = `Transfer(to = address(0))`; optional `Memo(caller, memo)`; seizure adds `Seized(caller, from, to, amount)`; policy change `PolicyUpdated`; pause `Paused/Unpaused(updater, features[])`; corporate actions `UIMultiplierUpdated`, `Announcement` / `EndAnnouncement`; new tokens `B20Created` from the factory `0xB20f000000000000000000000000000000000000`. — [B20 events reference](https://docs.base.org/specifications/b20/reference/events)
- "`approve()` is not policy gated", so an approval does not prove a transfer will succeed; "a blocked transfer reverts". — [Base docs, List Tokenized Stocks](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks)
- Prospectus on enforcement: "The smart contract governing the Securities includes blacklist, freeze, and pause functions operable by the Tokenisation Entity in its capacity as CSD... prohibited transactions may be blocked and the relevant Securities frozen or burned." A transfer to a person in a non-approved jurisdiction "could result in the Securities being frozen at the smart contract level". — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Corporate actions change the `multiplier` (WAD), not balances; "One B20 token does not permanently equal one share". Current non-1 multipliers in the API: SNDKc 8, PMc 1.5588, INFYc 1.0216, SANc 1.0106, NOKc 1.0020, NVDAc 1.00054, AAPLc 1.00050, GOOGLc 1.00038, METAc 1.00031, MUc 1.00010, ORCLc 1.00004, MRVLc 1.000002. — [Base docs](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks), [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)

### Inferences
- Policy 5 is a blocklist (or a composite that behaves as one), most likely a sanctions list shared across all Coinbase stock tokens. Any ordinary wallet, pool, router or smart account can send and receive. This matches "permissionless secondary market" and "no whitelisted wallets".
- Because the mint receiver policy is the same blocklist, the mint restriction is enforced by `MINT_ROLE` (held by the Supply Manager) and by the offchain AP process, not by an onchain allowlist of AP wallets.
- Policy 129 on `SEIZE_EXEMPT_POLICY` means every non-flagged address is exempt from seizure; only addresses the policy flags are seizable.
- Practical risk for an app: the issuer can change policy 5's membership or swap the policy ID at any time with no timelock, and can pause TRANSFER. Apps should simulate transfers and watch `PolicyUpdated`, `BlocklistUpdated` and `Paused`.

### Gaps
- The registry exposes no getter for policy type, so "blocklist" is established by behaviour (unlisted addresses authorised), not by reading a type field.
- I did not enumerate current blocklist members or DEFAULT_ADMIN / SEIZE / PAUSE role holders (would need full event-log scans; public RPC rate limits).

---

## 4. Where does the liquidity for the pooled tokens come from; any incentive programme or plan to add pools for the rest?

### Takeaway
Pool liquidity is supplied by whoever holds minted tokens, in practice the APs/market makers and third-party LPs; the issuer has no formal market-making arrangement and nobody is obliged to seed a pool. Aerodrome is the main venue, with some Uniswap pools. I found no Coinbase or Base liquidity-incentive programme and no announced schedule for pooling the remaining tickers.

### Cited Findings
- Live pool check (DexScreener batch endpoint, 22 Nov 2026) over the 90 tokens with supply > 0: at least 52 have a DexScreener pair and at least 38 have none. Pair venues: 40 Aerodrome (`aero` 32, `aerodrome` 8), 12 Uniswap. Only 30 tokens have a pair with at least $10k liquidity and 15 with at least $100k. Deepest: NVDAc about $1.62m, GOOGLc $1.55m, SNDKc $1.40m, SPCXc $0.88m, METAc $0.74m, MSFTc $0.43m, AAPLc $0.39m, ORCLc $0.29m. ANTc about $59k. — [DexScreener API](https://api.dexscreener.com/tokens/v1/base/0xb20000000000000000000016e38fd364d271ba28) (the endpoint returned one pair per token, so figures are for the top pair, and the "no pair" count is an upper bound if the response was capped)
- Minted tokens with no DexScreener pair (symbol, supply): AMCc 9,300; NIOc 15,319; VALEc 3,503; LIc 2,852; HSAIc 2,840; INFYc 2,824; BILIc 2,350; RIVNc 2,232; SOFIc 1,950; MPc 750; CMGc 715; GTLBc 575; ULc 564; RKLBc 547; BACc 520; SEc 447; BUDc 418; LULUc 250; WENc 242; ARMc 232; VSTc 215; MRKc 190; QCOMc 160; VRTc 151; ANETc 150; CRMc 140; LRCXc 133; JNJc 92; UNHc 70; APPc 66; PTONc 18; SOUNc 3.9; CBRSc 2.9; NVAXc 2.3; CAKEc 2.1; BIRDc 1.0; BMNRc 0.53; PMc 0.25. — [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500) cross-checked against [DexScreener](https://docs.dexscreener.com/api/reference)
- Day one: roughly $4.5m minted and about $3m of DEX liquidity in place. — [The Defiant](https://thedefiant.io/news/defi/coinbase-launches-tokenized-stocks-on-base)
- Aerodrome pools for the four launch tickers went live 24 Aug 2026; about $103m volume in the first days; NVDAc pool about $957k deep at launch; Bankr shipped an AI-agent LP tool four days later. No market maker, incentive or gauge named. — [PrimeXBT news](https://primexbt.com/news/aerodromes-tokenized-stock-pools-draw-103-million-in-volume-within-days-of-launc/)
- Prospectus: "The Issuer has not entered into any formal market making or liquidity provider arrangement with any Authorised Participant and takes no responsibility for doing so." — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Base's weekly roundup credits o1 Exchange's launchpad with "21%+ of Base Stock Token DEX trading volume"; Stonks Exchange launches memecoins quoted in Coinbase stock tokens as single-sided Uniswap V3 positions. These create pairs against already-liquid stock tokens; they do not add stock/USDC depth for unpooled tickers. — [Base on X, weekly roundup](https://x.com/base/article/2093599871638860005), [Stonks Exchange](https://www.thestonks.exchange/stocks) (from search snippets)
- Base disclaimer: "Base does not issue, offer, sell, custody, or make markets in these securities"; "Inclusion of any third-party protocol or venue is for developer reference only and is not an endorsement". — [Aave blog](https://aave.com/blog/coinbase-tokenized-stocks), [Base docs](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks)

### Inferences
- The sequence is: AP decides a ticker is worth carrying, places a creation order, receives tokens, then it (or a client) seeds an Aerodrome/Uniswap pool. Tickers with tiny supply and no pool (APPc 66 tokens, JNJc 92, UNHc 70) look like test or client-specific creations that were never put into an AMM.
- For the 325 zero-supply tickers, the listing is a pre-registered token address plus an approved prospectus, nothing more. They become buyable only when an AP mints.
- Anyone who holds a minted token can permissionlessly create a pool for it (transfers are not allowlisted), so a third party could bootstrap a market for a "minted, no pool" ticker, but only by first obtaining inventory from an existing holder.

### Gaps
- No source identifies who seeded any specific pool. I did not trace LP positions onchain.
- No evidence found for or against AERO gauge emissions on stock pools, or any Coinbase/Base LP incentive.
- No announced roadmap for which tickers get minted or pooled next.
- The caller's figure of 33 pooled tokens was measured differently (likely a liquidity threshold); my DexScreener run gives 52 with any pair and 30 with at least $10k. The report writer should present these as "about 30 to 50 tradable, depending on the liquidity floor".

---

## 5. What does nav_price mean, how often is it updated, and how many tokens have it right now?

### Takeaway
`nav_price` is the last value published by the token's Chainlink total-return reference feed (underlying price times multiplier), not a tradable quote. It appears for only 13 of 415 tokens. Only 90 of 415 have total_supply > 0.

### Cited Findings
- Counts from the live API on 22 Nov 2026 (one request, `page_size=500`, no `next_page_token`): 415 token records (the brief said 414); `total_supply` > 0 on 90; `total_supply` absent (zero) on 325; `first_mint_date` present on the same 90; `nav_price` present on 13; `adgm_isin` on 412 (missing: CBRSc, CADLc, SPBc); `icon_url` on 387; all have 8 decimals and addresses starting `0xb200000000`. — [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- The 13 with `nav_price`: GOOGLc, NVDAc, METAc, SPCXc, AMZNc, TSLAc, SNDKc, AAPLc, MSTRc, MSFTc, ANTc, INTCc, CRCLc. Their `nav_price_updated_at` values all fall between 2026-11-20T21:15Z and 2026-11-21T00:56Z (Friday US session and after-hours; 22 Nov is a Sunday). — [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Supply distribution: > 1 token: 87; > 10: 82; > 100: 75; > 1,000: 43; > 10,000: 7; none above 100,000. Sum of supply times nav_price over the 13 priced tokens is about $40.9m (GOOGLc $10.0m, NVDAc $8.1m, METAc $5.1m, SPCXc $3.9m, AMZNc $2.5m, TSLAc $2.3m, SNDKc $2.2m, AAPLc $2.1m, MSTRc $1.8m, MSFTc $1.3m, ANTc $1.3m). — computed from [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Onchain cross-check: `totalSupply()` is 0 for ADBEc; 14,935.96 for ANTc; 3,382.33 for ORCLc; 66.01 for APPc, matching the API. — [Base RPC](https://mainnet.base.org)
- Definition: "`nav_price` is the most recently published Chainlink-based NAV/reference value for the token. It is not a live bid/ask or execution price." "`nav_price_updated_at` is when `nav_price` was last updated onchain. Feeds update only on price deviation or heartbeat and hold their last value outside market hours". "JSON responses omit default-valued scalar fields... a zero `total_supply`... can be omitted... do not treat missing NAV data as a usable price." — [Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)
- Update cadence: "During market hours the feed updates on a 0.5% price deviation or at least every 24 hours (its heartbeat). Off-hours (nights, weekends, holidays, and corporate-action pauses) it stops updating and holds the last value". — [Base docs](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks)
- `first_mint_date` "can be absent if the token has never been minted". — [Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)

### Inferences
- `nav_price` coverage (13) tracks Chainlink feed coverage (14 tickers, section 6), not mint status: 77 minted tokens have no NAV in the API, so apps must price them from the underlying equity price times `multiplier`.
- A token without `total_supply` in the API is a token that has never been created; this is the single most useful field for telling users "not yet issued" versus "issued but illiquid".

### Gaps
- None material. Counts are a point-in-time snapshot and will move as APs mint.

---

## 6. Is there an official price oracle per token (Chainlink "Coinbase <ticker>" feeds, including "(24/7)" variants) and how many tickers have one?

### Takeaway
Chainlink is the official oracle, but only 14 tickers have a "Coinbase <ticker>" feed on Base (17 feeds in total, three of them "(24/7)" variants). The other roughly 400 listed tickers have no dedicated onchain feed.

### Cited Findings
- Chainlink Base mainnet directory (197 feeds, fetched 22 Nov 2026) contains 17 Coinbase equity feeds: Coinbase AAPL, AMZN, ANT / USD, COIN, CRCL, GOOGL, INTC, META, MSFT, MSTR, NVDA, SNDK, SPCX, TSLA (14 regular, `marketHours: us_equities_24/5`), plus Coinbase GOOGL (24/7), NVDA (24/7), TSLA (24/7). All: 8 decimals, 0.5% deviation threshold, 86,400 s heartbeat. Product type code `primaryTokenizedPrice`, sub-type `calculatedPrice`. — [Chainlink reference data directory](https://reference-data-directory.vercel.app/feeds-ethereum-mainnet-base-1.json)
- Selected proxy addresses: AAPL `0x787f13dEa48Db0897CbCDD985de77809D837F988`; NVDA `0x04689a41629776563E6822F76f2e57D148d28513`; NVDA (24/7) `0x48D9731AF6cc55b879FE76a4Bd1A6c2C0bDaf944`; GOOGL (24/7) `0xdD9b9EC942477AA672a15adF91AC5089BD86cD85`; TSLA (24/7) `0xa5Ccd0315346b9A8A1D0AFEcD7Cc4e820e405e96`; ANT / USD `0xeEDc7412E991a3F2BD693eb2aC7fB0F27d4660dA`; INTC `0xAB657C39bac0D5886250D70849e2E3E008F2EECB`; CRCL `0x0231cF2635D1E17bB5c2462cc7504Ba1fBd61f33`; COIN `0x408e44f504A7371a345F03a73dDC96A4b48e8aa7`. — [Chainlink reference data directory](https://reference-data-directory.vercel.app/feeds-ethereum-mainnet-base-1.json)
- Base docs list ten feed addresses (AAPL, AMZN, GOOGL, META, MSFT, MSTR, NVDA, SNDK, SPCX, TSLA) and say "Chainlink is the onchain price option at launch. Each tokenized equity has a Chainlink feed that runs 24/5, holds the last close on weekends and holidays, and freezes during corporate actions." — [Base docs](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks); contradicted in coverage by the [Chainlink directory](https://reference-data-directory.vercel.app/feeds-ethereum-mainnet-base-1.json), which has feeds for only 14 tickers versus 415 listed tokens
- Feeds are total-return: "Token Price = Underlying Equity Market Price × Multiplier"; "the token's DEX price does not feed the oracle"; the feed reads multiplier and a pause flag from Coinbase's Onchain Registry `0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD`. "never settle or liquidate against a frozen feed." — [Base docs](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks)
- During a corporate action "Mint and redeem pause offchain, but the token is not paused onchain, so transfers are not blocked." — [Base docs](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks)
- Aave describes Chainlink as "Coinbase's official oracle solution", with 24/5 feeds publishing Sunday 20:00 ET to Friday 20:00 ET. — [Aave blog](https://aave.com/blog/coinbase-tokenized-stocks)

### Inferences
- A COIN feed exists although no COINc record appears in the API list, so feed existence does not imply a live token; the reverse also holds (77 minted tokens have no feed).
- The "(24/7)" variants are not described in Base docs; from the name and the missing `marketHours` field they appear to keep publishing outside the 24/5 window. Their methodology is unverified.
- For the long tail, an app that wants a fair-value reference must use an offchain equity price source times the onchain `multiplier()`.

### Gaps
- No documentation found for how the "(24/7)" feeds source weekend prices.
- I did not call `latestRoundData()` on the feeds; freshness is taken from the API's `nav_price_updated_at`.

---

## 7. Hackathon guidance: "Base Stocks Maxxing" rules and builder resources on sourcing liquidity

### Takeaway
The official campaign is "Stocks Maxxing Season" (5 Nov to 5 Dec 2026, $100k+ prizes). Its builder resources are the read-only Tokenized Stocks API and the integration guide; it gives no guidance on sourcing liquidity and offers no mint or trade facility. Two rules matter for Stokd: projects that enable trading for US users are ineligible, and half the score is onchain traction.

### Cited Findings
- Timeline: applications open 5 Nov; partner brainstorm 6 to 13 Nov; build 13 Nov to 5 Dec; submission deadline 11:59 PM UTC on 5 Dec 2026. Prizes: $50,000 Base-track, $48,000 partner prizes, $6,000 community-voted build-in-public award. Tracks: Meme and Community Economies; Agentic Stock Finance; Programmable Stock Markets. — [base.org/stocksmaxxing](https://www.base.org/stocksmaxxing)
- Eligibility points: "Projects that enable trading for US users are not eligible"; participants 18+; teams that previously launched tokens are not eligible by default (exception for launches between 5 Aug and 4 Nov that ship a new stock-linked feature); winners subject to identity verification. Official rules at `/stocksmaxxing/rules`. — [base.org/stocksmaxxing](https://www.base.org/stocksmaxxing)
- Builder resources listed: Builder Codes, Tokenized Stocks API ("token contracts, supply, multipliers, reference values"), "Integrate tokenized stocks" guide, Builder Stack credits, docs, dashboard, Basescan. "Ideas to build: Coming soon". Nothing on Aerodrome, Uniswap, aggregators, a trade API, or liquidity. — [base.org/stocksmaxxing](https://www.base.org/stocksmaxxing)
- Partners with Telegram support groups: o1 Exchange, Bankr, Stonks Exchange, BaseStonk, Feel.cash, Hydropump by Hydrex. — [base.org/stocksmaxxing](https://www.base.org/stocksmaxxing)
- Judging per press: traction (real onchain usage) 50%, product quality 25%, public build activity 25%; "participants do not need to launch a token". — [Crypto Briefing](https://cryptobriefing.com/base-tokenized-stock-builder-competition/) (the campaign page itself does not publish the weights)
- Integration guidance that bears on listing unpooled tickers: "Presence in the response does not imply trading availability or eligibility"; "Tokens should be identified by address rather than ticker"; discover new tokens via the factory's `B20Created` event. — [Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview), [Base docs](https://docs.base.org/build-on-base/integrate-defi/list-tokenized-stocks)
- A partner's own docs state the same limit: "A network being online does not guarantee a usable trading route or sufficient liquidity"; "Primary minting and redemption are restricted to onboarded Authorized Participants." — [Feel.cash docs](https://docs.feel.cash/stocks/coinbase-tokenized-stocks)

### Inferences
- The campaign expects apps to route through existing DEX liquidity for tickers that have it. Showing a listed-but-unminted ticker as "not yet issued" is consistent with the official wording that presence in the API does not imply trading availability.
- Stokd must geo-restrict US users to stay eligible, independent of the liquidity question.

### Gaps
- I did not retrieve the text of the Official Rules page (`/stocksmaxxing/rules`); the weights above are from press.
- Partner Telegram groups were not read; any partner offer of inventory or OTC access for long-tail tickers would only be found there.

---

## 8. Synthesis: every route by which an ordinary self-custody wallet could get one of the tokens that has no AMM pool

### Takeaway
There are two different populations. For the 325 tokens with zero supply there is no route at all short of an Authorised Participant minting them. For the roughly 38 to 60 tokens that are minted but have no or negligible pool liquidity, the only route is a peer-to-peer or OTC transfer from a current holder, which is technically permissionless but has no public counterparty.

### Cited Findings
- Route A, DEX swap: works only where a pool exists; about 30 tokens have at least $10k in their top pair. — [DexScreener](https://docs.dexscreener.com/api/reference), [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Route B, primary creation: closed. "Persons other than Authorised Participants... may not place creation orders for Securities with the Issuer." APs must be Professional Clients or Market Counterparties approved by the issuer. — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Route C, onchain mint call: closed. `MINT_ROLE` is held by the Token Supply Manager, whose `create(...)` is invoked by an issuer-side operator key after offchain settlement. — [Base RPC](https://mainnet.base.org), [Basescan tx](https://basescan.org/tx/0x8b1304eb05b2e5f2ede570ed5f2cd4c31bd2c92f87555758997f1b0e8f5c901f)
- Route D, API: closed. The only API "does not provide trading, execution, issuance, minting, redemption, or custody functionality." — [Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)
- Route E, P2P/OTC from a holder: legally contemplated ("secondary acquisitions from Authorised Participants or other Holders"; APs may deal "on an OTC basis") and technically unrestricted (blocklist-only transfer policy), but no public OTC desk, RFQ endpoint or counterparty list exists. — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf), [Base RPC](https://mainnet.base.org)
- Route F, become a Vested Holder: possible for an individual via compliance checks, but it grants redemption and register rights only; it does not allow creation. — [ANTc prospectus](https://www.adgm.com/globalassets/market-disclosure/content/prospectus/coinbase-onchain-spv-ltd---prospectus-antc---18nov2026.pdf)
- Zero-supply tokens: `totalSupply()` = 0 onchain (ADBEc verified); 325 records carry no `total_supply`. Nothing exists to transfer. — [Base RPC](https://mainnet.base.org), [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)

### Inferences
- What is impossible, and why: buying any of the 325 unminted tickers (no units exist; creation is AP-only and gated by institutional status, an AP Agreement, an operator-signed `create` call and a 24-hour creation limit); minting from an app with USDC (no public endpoint, no role); getting an RFQ from Coinbase (none published); using a swap aggregator for a token with no pool (nothing to route to).
- What is possible without KYB or fees: (1) DEX swaps for the pooled set; (2) for minted-but-unpooled tickers, a bilateral transfer from a holder if one can be found, for example through partner channels or by watching `Transfer` logs from the AP inventory wallet, though that is a business-development task and not an integration; (3) permissionlessly creating a pool for a minted ticker once some inventory is obtained, which makes it buyable for everyone afterwards.
- What an app can do honestly today: split the catalogue into "tradable" (pool above a liquidity floor), "issued, no market" (supply > 0, no pool) and "not yet issued" (no `total_supply`), driven by the API's `total_supply` / `first_mint_date` fields plus a DEX-liquidity check, and subscribe to first-mint events (`Transfer` from the zero address, or `Created` on the Supply Manager) to flip tickers on as APs mint them. Mints have been arriving in waves (14 new tickers on 17 Nov 2026 alone).

### Gaps
- No identified counterparty for OTC purchases of minted-but-unpooled tickers.
- Intent/solver or cross-chain routes that might hold inventory were out of scope here (other researchers cover alternatives such as xStocks).
- Whether Coinbase's own app sources unpooled tickers for its users through an internal AP relationship is unknown.
