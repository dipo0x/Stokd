# Aggregators, RFQ networks, intent protocols and order books for unpooled Coinbase stock tokens on Base

Scope: Base mainnet (8453) only. All live tests were read-only (HTTP GET/POST quote calls and `eth_call` / `eth_getCode`), run on Sunday 22 Nov 2026 between about 22:38 and 23:02 UTC, when US equity markets were closed. Dummy taker address `0x1111111111111111111111111111111111111111` was used; no key, no sign-up, no transaction.

Labels used below:
- **[LIVE]** = verified by a live API or RPC call in this session.
- **[DOCS]** = read in documentation or an article, not independently tested.
- **[SIM]** = verified by a read-only `eth_call` simulation with a state override.

Headline numbers (all [LIVE]):
- Coinbase lists 415 tokens; 325 have zero supply; 90 are minted.
- 52 of the 90 minted tokens have a DexScreener pair; 38 do not.
- Of those 38, KyberSwap quotes 30, Velora/ParaSwap 15, CoW 16; 8 have no route anywhere tested.
- 25 sampled zero-supply tokens: 0 routes on any router.

## Key Question 1: Do pools exist against other quote tokens or on venues DexScreener misses?

### Takeaway
The "no pool" set is really two different sets: 325 tokens that have never been minted (total supply 0, so no pool or order book can ever fill a buy until Coinbase or an authorized participant mints), and 38 minted tokens that DexScreener does not show but most of which do have real, routable liquidity. Non-USDC quote tokens are not the gap; the gap is DexScreener itself, which hides pools with no recent trades and cannot see a prop AMM.

### Cited Findings

Supply (the dominant fact):
- [LIVE] The Coinbase list returns 415 tokens (the brief said 414), all with `decimals: 8`. Only 90 carry a `total_supply` and a `first_mint_date`; 325 have neither field. — [Coinbase tokenized-stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- [LIVE] On-chain `totalSupply()` is exactly 0 for ADBEc, JPMc, CRWDc, WMTc, DISc, Vc, BAc, XOMc and PEPc. It matches the Coinbase figure for minted tokens (NVDAc 62,019.73777574; ORCLc 3,382.32766471; AAPLc 6,033.15609293; KOc 1,502). — `eth_call` to selector `0x18160ddd` on [Base public RPC](https://mainnet.base.org)
- [DOCS] Galaxy Research (28 Aug 2026) observed the same pattern at launch: "Coinbase created contracts for 13 stocks, but only four have circulating supply", and "Authorized participants, which are institutional market makers, buy the shares." — [Galaxy Research](https://www.galaxy.com/insights/research/coinbase-tokenized-stocks-base-third-party-issuer-sec-innovation-exemption)

DexScreener behaviour:
- [LIVE] The batch endpoint `/tokens/v1/base/<up to 30 addresses>` returned exactly one pair per token: 52 pairs for 52 tokens across all 415 addresses (dexIds: `aero` 33, `uniswap` v4 12, `aerodrome` 7). 51 were USDC pairs and one (MSTRc) was a cbBTC pair. — [DexScreener tokens endpoint](https://api.dexscreener.com/tokens/v1/base/0xb20000000000000000000078ee7ce2fE4908108C)
- [LIVE] The per-token endpoint returns every pair. NVDAc has 30 pairs, including NVDAc/WETH on Aero ($132,781 liquidity), Uniswap v3 and v4 pools against WETH, ETH, WBTC and KAI, and venues `nami`, `hydrex`, `topaz`, `equalizer`. MSTRc has an Aero MSTRc/USDC pool with $478,747 liquidity that the batch endpoint did not return because the cbBTC pair ranked first. — [DexScreener token-pairs endpoint](https://api.dexscreener.com/token-pairs/v1/base/0xb20000000000000000000078ee7ce2fE4908108C)
- [LIVE] No zero-supply token had a DexScreener pair. 38 minted tokens had none on either endpoint (checked individually: NIOc, AMCc, SOFIc, RIVNc, BACc, VALEc, CMGc all returned `[]`). — [DexScreener token-pairs endpoint](https://api.dexscreener.com/token-pairs/v1/base/0xb2000000000000000000002D2B5dc53c61f1bA06)

Pools DexScreener misses:
- [LIVE] GeckoTerminal lists three NIOc/USDC pools that DexScreener omits: `aerodrome-slipstream-3` pool `0x484cc2ca594ced3fe38362fe950c60ce66f53f6d` (reserve $48,483.89, 24h volume 0), `aero-slipstream-base` pool `0x806c856ef7d5559a02554e32463e5fc485908c57` ($102.97) and `0x99ed4626a8f7a7237b450a63a6a053fca9dc62e7` ($90.34). All show zero 24h volume. — [GeckoTerminal token pools](https://api.geckoterminal.com/api/v2/networks/base/tokens/0xb2000000000000000000002D2B5dc53c61f1bA06/pools)
- [LIVE] On-chain, pool `0x484c…3f6d` (factory `0xf8f2eB4940CFE7d13603DDDD87f123820Fc061Ef`, fee 100, tick spacing 1) holds 12,607.46 NIOc and 13,548.67 USDC. That is about 82% of NIOc's 15,319 total supply sitting in one pool. Pool `0x806c…8c57` (factory `0x9CB220581b91b0C83223012FE69688b92aD07a76`, fee 500, tick spacing 10) holds 25.95 NIOc and 31.07 USDC. — `balanceOf` calls on [Base public RPC](https://mainnet.base.org)
- [LIVE] GeckoTerminal returns `{"data":[]}` for AMCc, ADBEc and BACc, and 404 for JPMc. Its keyless limit is tight: 9 of 14 consecutive calls spaced 2.2 s apart returned HTTP 429. — [GeckoTerminal token pools](https://api.geckoterminal.com/api/v2/networks/base/tokens/0xB200000000000000000000CD7e6b8042cb7c2BB5/pools)
- [LIVE] Empty, initialised pools already exist for some zero-supply tokens. ADBEc/USDC pool `0x80997E422e1d03f8d41Fe831A306df674128050d` (factory `0x9CB2…7a76`, tick spacing 10) has `liquidity() = 0`, 0 USDC, and `slot0` tick −9222. CRWDc (`0x579DDB21ae2aCE4D0694b7FCB64491a585815959`), VSTc and BIRDc have the same kind of empty pool. JPMc, XOMc and 16 other sampled zero-supply tokens have none. No Uniswap v3 ADBEc/USDC pool exists at fee 500 or 3000. — `getPool` calls on [Base public RPC](https://mainnet.base.org)

Market context:
- [DOCS] Reported Aerodrome share of Coinbase stock-token volume on Base ranges from 76% to 96.5% depending on source and window; one snapshot found about $6.07M aggregate displayed liquidity across leading Aerodrome pools. — [CryptoSlate](https://cryptoslate.com/coinbase-stock-tokens-passed-1-billion-in-reported-trades-but-their-exit-depth-remains-unproven/); [Weiss Ratings](https://weissratings.com/en/weiss-crypto-daily/aerodrome-just-won-96-5-of-coinbase-s-tokenized-stock-trades) (search-result summaries only; the CryptoSlate page returned HTTP 403 on fetch)

### Inferences
- Stokd's figures (33 pooled, 367 unpooled) overstate the problem in one direction and understate it in another. Roughly 325 tokens are unbuyable by anyone because no token exists, and roughly 30 minted tokens that Stokd treats as unpooled are in fact routable today.
- DexScreener appears to drop pools with no recent trades. The NIOc pools are indexed by GeckoTerminal with zero 24h volume, and Kyber's cached pool state for `0x806c…` was about 450,000 blocks old. A DexScreener filter on `quoteToken == USDC` from the batch endpoint will also miss any token whose top pair is not USDC (MSTRc today).
- Tick −9222 on the empty ADBEc pool implies about $251 per ADBEc (USDC is token0, 6 vs 8 decimals). Someone initialised it at a plausible price and never added liquidity.
- A cheaper and more reliable "is this buyable" test than any indexer is: `total_supply > 0` from the Coinbase API, then a live quote.

### Gaps
- I did not enumerate every pool on every factory for all 90 minted tokens; the 38-token result relies on router quotes (Key Question 2), not a full on-chain factory scan.
- PancakeSwap and Maverick were not checked directly. No router returned a route through either for the tokens tested.
- I could not identify who holds the supply of the 8 minted tokens with no route (MPc, GTLBc, VSTc, MRKc, VRTc, CRMc, JNJc, BIRDc). Blockscout's holders API returned non-JSON, and a `Transfer` log search around the estimated mint block returned nothing (Base's average block time is not 2 s, so the block estimate was off).

## Key Question 2: Do keyless quote endpoints return a route for a $25 USDC buy?

### Takeaway
Yes for most minted tokens, no for every zero-supply token. KyberSwap's keyless aggregator API is the standout: it quoted 30 of the 38 minted tokens DexScreener misses, including 12 served only by a prop AMM labelled `fermi` that no other router reached, and nine of those quotes were confirmed executable by simulation. Velora, which Stokd uses today, quoted only 15 of the 38.

### Cited Findings

Sweep of the 38 minted tokens with no DexScreener pair ($25 USDC in):
- [LIVE] KyberSwap returned a route for 30, Velora/ParaSwap for 15, CoW for 16. Every token quoted by ParaSwap or CoW was also quoted by Kyber. — [KyberSwap routes API](https://aggregator-api.kyberswap.com/base/api/v1/routes?tokenIn=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&tokenOut=0xB200000000000000000000CD7e6b8042cb7c2BB5&amountIn=25000000); [ParaSwap prices API](https://api.paraswap.io/prices?srcToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&destToken=0xb2000000000000000000002D2B5dc53c61f1bA06&amount=25000000&srcDecimals=6&destDecimals=8&side=SELL&network=8453&version=6.2); [CoW quote API](https://api.cow.fi/base/api/v1/quote)
- [LIVE] 12 tokens route on Kyber only, through exchange `fermi` (contract `0xe2e3f51dd6b30b665fbe857e5a9abd12280fd0cf`): AMCc, RIVNc, SOFIc, CMGc, RKLBc, BACc, LULUc, QCOMc, ANETc, LRCXc, UNHc, APPc. Implied prices per token from the $25 quote: AMCc $2.84, RIVNc $11.33, SOFIc $13.80, CMGc $38.56, BACc $50.81, RKLBc $51.98, LULUc $110.49, QCOMc $166.27, ANETc $186.32, LRCXc $205.25, UNHc $361.31, APPc $381.33. — [KyberSwap routes API](https://aggregator-api.kyberswap.com/base/api/v1/routes?tokenIn=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&tokenOut=0xB200000000000000000000CD7e6b8042cb7c2BB5&amountIn=25000000)
- [LIVE] The `fermi` contract has 9,684 bytes of code and holds 0 USDC and 0 of AMCc, SOFIc, BACc, MRKc and NVDAc, so inventory is held elsewhere and pulled at swap time. — `eth_getCode` and `balanceOf` on [Base public RPC](https://mainnet.base.org)
- [SIM] Building the Kyber route (`POST /route/build`) and running it as an `eth_call` from the dummy address, with USDC balance and allowance injected by state override (USDC mapping slots 9 and 10), returned output within 0.002% of the quote for all nine tokens tried. Fermi routes: AMCc 8.79224903 (quoted 8.79235937), SOFIc 1.8078124, BACc 0.49204639, UNHc 0.06919549, QCOMc 0.15004885, RIVNc 2.20083396, CMGc 0.6484042. Aerodrome routes as controls: NIOc 9.30379139, ORCLc 0.23801865. — [KyberSwap route build API](https://aggregator-api.kyberswap.com/base/api/v1/route/build) plus [Base public RPC](https://mainnet.base.org)
- [LIVE] 8 minted tokens returned no route on ParaSwap, Kyber or CoW: BIRDc, CRMc, GTLBc, JNJc, MPc, MRKc, VRTc, VSTc. Three of them (CRMc, JNJc, MRKc) were first minted on 17 Nov 2026 within 51 minutes of each other. — [Coinbase tokenized-stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- [LIVE] Where ParaSwap quoted, routes were single-hop through Aerodrome Slipstream (`aerocl`, `aerodromeslipstreamfactory3`) and occasionally Uniswap v4. Depth is thin for some: ParaSwap rejected a $250 buy of SEc, CBRSc, NVAXc, CAKEc and PMc, and a $25 buy of RKLBc, WENc, APPc, PTONc and BMNRc, with `ESTIMATED_LOSS_GREATER_THAN_MAX_IMPACT`. — [ParaSwap prices API](https://api.paraswap.io/prices?srcToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&destToken=0xB2000000000000000000003088798F6d0722AaAC&amount=250000000&srcDecimals=6&destDecimals=8&side=SELL&network=8453&version=6.2)

Zero-supply tokens:
- [LIVE] 25 zero-supply tokens (22 random plus ADBEc, JPMc, CRWDc) returned no route on ParaSwap (`No routes found with enough liquidity`), Kyber (`route not found` or `token not found`) or CoW (`NoLiquidity`). — same three endpoints as above

Per-router results for five probe tokens (ORCLc pooled; NIOc and AMCc minted but absent from DexScreener; MRKc minted with no route; ADBEc zero supply):

| Router | Key needed? | ORCLc | NIOc | AMCc | MRKc | ADBEc |
|---|---|---|---|---|---|---|
| Velora / ParaSwap `/prices` | No | 0.23861302 | 9.46528262 | 404 no routes | 404 no routes | 404 no routes |
| Velora Delta `/delta/prices` | No | 0.23855516 | 9.4618882 | 400 `NoAvailablePrices` | 400 `NoAvailablePrices` | 400 `UnsupportedToken` |
| KyberSwap `/routes` | No (legacy URL) | 0.238616 | 9.30393242 | 8.79 via `fermi` | 400 route not found | 400 route not found |
| OpenOcean v4 `/quote` | No | 0.23861302 | 9.46523753 | outAmount 0 | outAmount 0 | outAmount 0 |
| LI.FI `/quote` | No (then 429) | 0.23801648 via `fly` | 9.44214191 via `fly` | 404, route filtered | 429 | 404 no quotes |
| Relay `/quote` | No | 0.2382578 | 9.29095827 | 9.38466975 | 400 `NO_SWAP_ROUTES_FOUND` | 400 `NO_SWAP_ROUTES_FOUND` |
| CoW `/quote` | No | 0.23855868 | 9.46030031 | 404 `NoLiquidity` | 404 `NoLiquidity` | 404 `NoLiquidity` |
| Bebop PMM v3 | No | `TokenNotSupported` | `TokenNotSupported` | `TokenNotSupported` | `TokenNotSupported` | `TokenNotSupported` |
| Bebop router (JAM v2) | No | 0.22191007 | no routes | no routes | no routes | no routes |
| Odos `/sor/quote/v2` | Unknown | HTTP 530 | HTTP 530 | HTTP 530 | HTTP 530 | HTTP 530 |
| 0x `/swap/permit2/price` | Yes | 401 | 401 | 401 | 401 | 401 |
| 1inch `/swap/v6.0/8453/quote` | Yes | 401 | 401 | 401 | 401 | 401 |
| Uniswap Trading API `/v1/quote` | Yes | 401 | 401 | 401 | 401 | 401 |
| Hashflow `/taker/v3/rfq` | Yes | 403 | 403 | 403 | 403 | 403 |

Sources for the table (all [LIVE]):
- [ParaSwap prices](https://api.paraswap.io/prices?srcToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&destToken=0xb200000000000000000000347AFbA223D7B6b63C&amount=25000000&srcDecimals=6&destDecimals=8&side=SELL&network=8453&version=6.2)
- [Velora Delta prices](https://api.paraswap.io/delta/prices?srcToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&destToken=0xb200000000000000000000347AFbA223D7B6b63C&amount=25000000&srcDecimals=6&destDecimals=8&side=SELL&chainId=8453)
- [KyberSwap routes](https://aggregator-api.kyberswap.com/base/api/v1/routes?tokenIn=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&tokenOut=0xb200000000000000000000347AFbA223D7B6b63C&amountIn=25000000)
- [OpenOcean quote](https://open-api.openocean.finance/v4/base/quote?inTokenAddress=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&outTokenAddress=0xb200000000000000000000347AFbA223D7B6b63C&amountDecimals=25000000&gasPriceDecimals=10000000)
- [LI.FI quote](https://li.quest/v1/quote?fromChain=8453&toChain=8453&fromToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&toToken=0xb200000000000000000000347AFbA223D7B6b63C&fromAmount=25000000&fromAddress=0x1111111111111111111111111111111111111111)
- [Relay quote](https://api.relay.link/quote) (POST)
- [CoW quote](https://api.cow.fi/base/api/v1/quote) (POST)
- [Bebop PMM quote](https://api.bebop.xyz/pmm/base/v3/quote?buy_tokens=0xb200000000000000000000347AFbA223D7B6b63C&sell_tokens=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&sell_amounts=25000000&taker_address=0x1111111111111111111111111111111111111111)
- [Bebop router quote](https://api.bebop.xyz/router/base/v1/quote?buy_tokens=0xb200000000000000000000347AFbA223D7B6b63C&sell_tokens=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&sell_amounts=25000000&taker_address=0x1111111111111111111111111111111111111111)
- [Odos quote](https://api.odos.xyz/sor/quote/v2) (POST; Cloudflare error 1033 on every call)
- [0x price](https://api.0x.org/swap/permit2/price?chainId=8453&sellToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&buyToken=0xb200000000000000000000347AFbA223D7B6b63C&sellAmount=25000000) ("No API key found in request")
- [1inch quote](https://api.1inch.dev/swap/v6.0/8453/quote?src=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&dst=0xb200000000000000000000347AFbA223D7B6b63C&amount=25000000) ("Unauthorized")
- [Uniswap Trading API](https://trade-api.gateway.uniswap.org/v1/quote) ("Unauthenticated api key or session")
- [Hashflow RFQ](https://api.hashflow.com/taker/v3/rfq) (Cloudflare 403 page)

Other details from the same calls:
- [LIVE] LI.FI rejected an AMCc route with "Price impact of 99.9996% (in 25.0429 USD, out 0.0001 USD) is higher than the max allowed 10%", and returned `priceUSD: 0.0000000001` for ADBEc. After about five keyless calls it answered `429 Rate limit exceeded, retry in 2 hours`. — [LI.FI quote](https://li.quest/v1/quote?fromChain=8453&toChain=8453&fromToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&toToken=0xB200000000000000000000CD7e6b8042cb7c2BB5&fromAmount=25000000&fromAddress=0x1111111111111111111111111111111111111111)
- [LIVE] Relay's AMCc quote (9.38466975 AMCc, swap target `0x5567954cd026cebfe486062cb75848e0f1c12e58`) reported `amountUsd: 0` and 0% impact for the output, meaning Relay has no price for the token. Its NIOc quote reported −7.49% total impact while ParaSwap valued the same trade at +1.9%. — [Relay quote](https://api.relay.link/quote)
- [LIVE] The CoW quote response carries `protocolFeeBps: "2"`; the Velora Delta response carries `partner: "anon"`, `partnerFee: 0.01`. — [CoW quote](https://api.cow.fi/base/api/v1/quote); [Velora Delta prices](https://api.paraswap.io/delta/prices?srcToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&destToken=0xb2000000000000000000002D2B5dc53c61f1bA06&amount=25000000&srcDecimals=6&destDecimals=8&side=SELL&chainId=8453)
- [DOCS] KyberSwap's new gateway `https://api.kyberswap.com/swap/` requires an `X-Api-Key` obtained from its business development team; "the older base URL still works but is rate limited". `X-Client-Id` is marked required on `GET /routes`, and requests without it get "stricter rate limits". KyberSwap charges no fee unless the integrator sets `chargeFeeBy`; positive slippage initially accrues to KyberSwap. — [KyberSwap aggregator API spec](https://docs.kyberswap.com/kyberswap-solutions/kyberswap-aggregator/aggregator-api-specification/evm-swaps)

### Inferences
- Adding KyberSwap as a second router is the single highest-leverage change available before 5 December. On this snapshot it would take routable minted tokens from about 67 (52 with a DexScreener pair plus 15) to about 82 of 90, with no contract work.
- The 52 tokens with a DexScreener pair were not each re-tested on every router; ORCLc was the only control. The 67 and 82 figures assume those 52 route.
- Router USD valuations for these tokens are unreliable (LI.FI, Relay and ParaSwap disagree by several percent and sometimes have no price at all). Stokd should judge a quote against its own oracle price times the token's multiplier, not against the router's `destUSD` or price-impact field.
- Fermi was quoting on a Sunday night. Whether it quotes tighter, wider or not at all during US market hours is unknown.

### Gaps
- No independent reference price was pulled, so I cannot say how far the Fermi or thin-pool quotes sit from fair value. The implied prices look plausible but are unverified.
- The operator of the Base `fermi` contract is unidentified. DefiLlama lists "FermiSwap" as "a prop AMM on Ethereum" with Ethereum as its only chain ([DefiLlama API](https://api.llama.fi/protocol/fermiswap)), and press coverage of the KyberSwap integration describes Ethereum mainnet only ([Crypto Briefing](https://cryptobriefing.com/kyberswap-integrates-propamms-titan/), search summary). I found no announcement of Fermi on Base or of it quoting stock tokens.
- Odos could not be tested (HTTP 530 on every call). 0x, 1inch, Uniswap Trading API and Hashflow need keys and were not tested beyond the auth error.
- Simulation proves the route executes against current state for a $25 trade. It does not prove size, and it is not a substitute for a real fill.

## Key Question 3: Which aggregators run RFQ or private market-maker liquidity on Base, and do any quote Coinbase tokenized stocks?

### Takeaway
One private-liquidity source demonstrably quotes Coinbase stock tokens that have no AMM pool: the `fermi` prop AMM reachable through KyberSwap. Bebop's PMM explicitly rejects every stock token tested, CoW and Velora Delta only quote what AMMs can already fill, and the keyed networks (0x RFQ, 1inch Fusion, Hashflow, UniswapX) could not be tested.

### Cited Findings
- [LIVE] KyberSwap routes 12 stock tokens solely through `fermi`, and those routes simulate successfully (see Key Question 2). — [KyberSwap routes API](https://aggregator-api.kyberswap.com/base/api/v1/routes?tokenIn=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&tokenOut=0xB2000000000000000000003eF37a7c863DC1482A&amountIn=25000000)
- [LIVE] Bebop PMM v3 answers `TokenNotSupported` for ORCLc, NIOc, AMCc, MRKc and ADBEc, including ORCLc with $308K of pool liquidity. Bebop's JAM solver route found ORCLc through on-chain liquidity but nothing for the others. — [Bebop PMM quote](https://api.bebop.xyz/pmm/base/v3/quote?buy_tokens=0xb200000000000000000000347AFbA223D7B6b63C&sell_tokens=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&sell_amounts=25000000&taker_address=0x1111111111111111111111111111111111111111)
- [LIVE] Velora Delta returns `UnsupportedToken` for ADBEc and `NoAvailablePrices` for AMCc and MRKc, and quotes NIOc and ORCLc at the AMM price minus a fee. — [Velora Delta prices](https://api.paraswap.io/delta/prices?srcToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&destToken=0xB200000000000000000000CD7e6b8042cb7c2BB5&amount=25000000&srcDecimals=6&destDecimals=8&side=SELL&chainId=8453)
- [LIVE] CoW solvers quote only where AMM liquidity exists: 16 of 38, and none of the 12 Fermi-only tokens. — [CoW quote API](https://api.cow.fi/base/api/v1/quote)
- [DOCS] UniswapX on Base moved from Priority auctions to DutchV3 RFQ auctions in June 2026. Quoters are permissioned; the winning quoter holds an exclusivity window, after which filling is permissionless. — [Uniswap developer changelog](https://developers.uniswap.org/docs/changelog/completed-notifications/uniswapx-rfq-auctions-on-base-and-arbitrum); [UniswapX fillers overview](https://developers.uniswap.org/docs/liquidity/uniswapx/filling/overview) (search summaries; the changelog `.md` URL returned 404 on direct fetch)
- [DOCS] KyberSwap's API exposes RFQ sources only on V1 endpoints, with a "rate limit per wallet during encoding"; its beta `GET /swap` "may consume a live market maker quote" and is limited to whitelisted partners. — [KyberSwap aggregator API spec](https://docs.kyberswap.com/kyberswap-solutions/kyberswap-aggregator/aggregator-api-specification/evm-swaps)
- [DOCS] Blockworks Research names Tessera (Wintermute-associated) and ElfomoFi as prop AMMs active on Base, with ElfomoFi's volume all in WETH/USDC. — [Blockworks Research](https://blockworks-research.beehiiv.com/p/prop-amms-expand-to-base) (search summary)

### Inferences
- RFQ and PMM networks quote from a per-token allowlist maintained by each market maker. A token gets coverage when a maker decides to carry inventory, not because an integrator asks. None of them can help with a zero-supply token.
- Fermi's coverage (large-cap names such as BACc, UNHc, QCOMc with small on-chain supply) looks like a maker with primary-market access warehousing inventory off-pool. That is the profile of counterparty Stokd would want filling its own RFQ, but I could not identify them.

### Gaps
- Whether 0x RFQ, 1inch Fusion resolvers, Hashflow makers or UniswapX quoters quote any Coinbase stock token is unknown; all require keys.
- I found no public statement from any RFQ network about tokenized-equity coverage on Base.

## Key Question 4: Limit-order and intent primitives on Base that work with any ERC-20 and need no pool

### Takeaway
Several audited settlement contracts are already deployed on Base and can settle a signed USDC-for-stock order between two wallets with no pool: 1inch Limit Order Protocol v4, 0x v4 limit/OTC orders, AirSwap SwapERC20 and Seaport. None supplies a ready-made order book for these tokens without a key, so Stokd would host order discovery itself. CoW Protocol, the most attractive on paper, is ruled out for unpooled tokens because it refuses orders for tokens it cannot price. KyberSwap Limit Order is the only one with a keyless hosted book that already carries stock-token orders, but each fill needs Kyber's operator co-signature.

### Cited Findings

Token compatibility (applies to every primitive):
- [LIVE] The stock tokens are B20 precompile tokens: `eth_getCode` returns the single byte `0xef`. — [Base public RPC](https://mainnet.base.org)
- [DOCS] "B20 is a superset of ERC-20. Every ERC-20 call (`transfer`, `transferFrom`, `approve`, `balanceOf`, `allowance`, and the standard events) behaves exactly as the standard specifies". B20 adds ERC-2612 `permit` but not ERC-3009. Transfers are gated by sender, receiver and executor policies; `approve` is not policy-gated. — [Base B20 spec (Beryl)](https://docs.base.org/base-chain/specs/upgrades/beryl/b20)
- [LIVE] NVDAc, ADBEc and NIOc all use policy ID 5 for `TRANSFER_SENDER_POLICY`, `TRANSFER_RECEIVER_POLICY`, `TRANSFER_EXECUTOR_POLICY` and `MINT_RECEIVER_POLICY`; policy admin is `0xEC0F05C174e54FBf0Fe16ad930a8AFEbCe612812`. `isAuthorized(5, x)` is true for a random address, CoW settlement, Permit2 and the 1inch router. `pausedFeatures()` is empty. — `policyId(bytes32)` on the tokens and `isAuthorized(uint64,address)` on the PolicyRegistry `0x8453000000000000000000000000000000000002` via [Base public RPC](https://mainnet.base.org)
- [DOCS] Policy IDs encode the type in the top byte, and a `BLOCKLIST` policy means "All accounts authorized by default; explicitly listed accounts are denied." The issuer can pause transfers and, via `burnBlocked`, burn a blocked account's balance. — [Base B20 spec (Beryl)](https://docs.base.org/base-chain/specs/upgrades/beryl/b20)

Comparison (deployment column is [LIVE] via `eth_getCode` / view calls on [Base public RPC](https://mainnet.base.org) unless marked):

| Primitive | Live on Base | Posting gasless? | Who can fill | Key / API | Works for a token with no pool? |
|---|---|---|---|---|---|
| CoW Protocol limit orders | Yes. Settlement `0x9008D19f58AAbD9eD0D60971565AA8510560ab41` (16,165 bytes), ComposableCoW present; `api.cow.fi/base` answers | Yes (signed intent) | Bonded solvers only | No key for quote | No. `NoLiquidity` |
| 1inch Limit Order Protocol v4 | Yes. `0x111111125421cA6dc452d289314280a0f8842A65`, EIP-712 domain "1inch Aggregation Router" v6, chain 8453 | Yes (signed order) | Anyone who has the signed order | 1inch Orderbook API needs a key; contract needs none | Yes at contract level |
| 0x v4 limit / OTC orders | Yes. Exchange proxy `0xDef1C0ded9bec7F1a1670819833240f027b25EfF` has implementations registered for `fillLimitOrder` (`0xf6274f66`) and `fillOtcOrder` (`0xdac748d4`); `getProtocolFeeMultiplier()` = 0 | Yes (signed order) | Anyone, or a named taker | 0x API needs a key; hosted orderbook not on Base | Yes at contract level |
| KyberSwap Limit Order | Yes. Contract `0xcab2FA2eeab7065B45CBcF6E3936dDE2506b4f6C` | Yes | Takers, with Kyber operator co-signature | Keyless read endpoint works | Yes; stock-token orders already exist |
| AirSwap SwapERC20 | Yes. `0xD82E10B9A4107939e55fCCa9B53A9ede6CF2fC46`, EIP-712 domain "SWAP_ERC20" v4.3, `protocolFee()` = 5 | Yes (signed order) | Named or open counterparty | None needed for the contract | Yes at contract level |
| Seaport 1.5 / 1.6 | Yes. `0x00000000000000ADc04C56Bf30aC9d3c0aAF14dC` (24,367 bytes), `0x0000000000000068F116a894984e2DB1123eB395` (23,981 bytes) | Yes (signed order) | Anyone | None for the contract | Yes at contract level |
| UniswapX | Yes. PriorityOrderReactor `0x000000001Ec5656dcdB24D90DFa42742738De729` (13,136 bytes) | Yes | Permissioned quoters first, then anyone | Trading API needs a key (401) | Unverified |
| Velora Delta | Yes. `0x0000000000bbf5c5fd284e657f01bd000933c96d` (5,215 bytes) | Yes | Velora's solver set | Keyless | No. `UnsupportedToken` / `NoAvailablePrices` |
| Uniswap v4 hooks | PoolManager `0x498581fF718922c3f8e6A244956aF099B2652b2b` (24,009 bytes) | No (on-chain position) | Any swapper | None | Creates a pool rather than avoiding one |

Per-primitive evidence:
- [DOCS] CoW: a token must "have a valid price from a price estimator" for a reference order; otherwise the API returns `NoLiquidity` "when requesting a quote or placing an order." Base's reference size is not listed on the page. The recommended fix is to bootstrap a pool against the chain's native token and notify solvers. — [CoW Protocol token requirements](https://docs.cow.fi/cow-protocol/reference/core/tokens)
- [LIVE] CoW returned `{"errorType":"NoLiquidity","description":"no route found"}` for ADBEc, AMCc, MRKc and 22 of the 38 minted tokens. — [CoW quote API](https://api.cow.fi/base/api/v1/quote)
- [DOCS] CoW fees: a surplus fee of 50% of surplus capped at 0.98% of volume applies to out-of-market limit orders; partner fees are capped at 100 bps and CoW retains 15% of them. — [CoW fee docs](https://docs.cow.fi/governance/fees); [CoW partner fee](https://docs.cow.fi/governance/fees/partner-fee) (search summaries)
- [DOCS] 1inch: the Orderbook API requires "a valid 1inch API Key" from the 1inch Business portal; the protocol supports "anyone fetching these signed orders to execute trades by submitting them on-chain". A FeeTaker extension exists for resolver and integrator fees. — [1inch Orderbook quick start](https://business.1inch.com/portal/documentation/apis/orderbook/quick-start); [1inch limit-order SDK README](https://cdn.jsdelivr.net/npm/@1inch/limit-order-sdk@5.3.0/README.md); [OpenZeppelin fee audit](https://www.openzeppelin.com/news/1inch-protocol-fee-audit) (search summaries)
- [DOCS] 0x: the hosted Orderbook API covers Ethereum, BSC and Polygon, and an older docs version says it "is not actively supported" and is "temporarily not accepting new integrators". — [0x Orderbook API introduction](https://0x.org/docs/0x-orderbook-api/introduction); [0x Orderbook API v1.0](https://0x.org/docs/1.0/0x-orderbook-api/introduction) (search summaries; the two versions conflict on status)
- [LIVE] KyberSwap Limit Order: `GET /read-partner/api/v1/orders?chainId=8453&makerAsset=<NVDAc>&takerAsset=<USDC>` returned 12 active NVDAc-for-USDC orders from maker `0xf3b1723b68bc00d437c5828043a792fe94e1035b`, with `makerTokenFeePercent: "30"` and `allowedSenders` set to the zero address. `/orders/pairs?chainId=8453` returned 29,176 pairs, 18 involving stock tokens, including thin names WENc/USDC, HTZc/USDC, DUOLc/USDC and stock-to-stock TSLAc/SPCXc. The `/read-ks/` variant of the orders endpoint requires a `maker` parameter. — [KyberSwap limit-order orders endpoint](https://limit-order.kyberswap.com/read-partner/api/v1/orders?chainId=8453&makerAsset=0xb20000000000000000000078ee7ce2fE4908108C&takerAsset=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913); [pairs endpoint](https://limit-order.kyberswap.com/read-partner/api/v1/orders/pairs?chainId=8453); [contract-address endpoint](https://limit-order.kyberswap.com/read-ks/api/v1/configs/contract-address?chainId=8453)
- [DOCS] KyberSwap Limit Order: makers call `/write/api/v1/orders/sign-message`, sign the EIP-712 message and post to `/write/api/v1/orders`; "No gas required to place." Takers pay "gas and a protocol fee", and "every fill requires a fresh KyberSwap Operator co-signature." Cancels are gasless (up to 5 minutes) or on-chain. — [KyberSwap Limit Order API](https://docs.kyberswap.com/developer-guide/limit-order-api)
- [DOCS] UniswapX: limit orders are documented for Ethereum mainnet through a separate endpoint and the ExclusiveDutchOrderReactor; I found nothing confirming limit orders or arbitrary-token support on Base. — [UniswapX filling on mainnet](https://developers.uniswap.org/docs/liquidity/uniswapx/filling/mainnet/filling-on-mainnet) (search summary)

### Inferences
- The realistic menu for a two-week build is: (a) reuse a deployed settlement contract (1inch LOP v4, 0x v4 OTC orders, AirSwap SwapERC20) and host signed orders in Stokd's own backend, or (b) write a small custom escrow (Key Question 5). Option (a) removes contract-audit risk but adds SDK and signature-format work, and none of those contracts natively enforces an oracle price cap.
- "Gasless" always needs one prior on-chain `approve` (or a B20 `permit`) from the USDC holder to the settlement contract. With Base Account spend permissions Stokd may be able to fold that into its existing flow.
- Event names for "live trades" are from prior knowledge of these contracts, not re-read from source in this session: CoW emits `Trade` from the settlement contract, 1inch emits `OrderFilled(orderHash, remainingMakingAmount)`, 0x v4 emits `LimitOrderFilled` / `OtcOrderFilled`, AirSwap emits `SwapERC20`, Seaport emits `OrderFulfilled`. In every case the underlying USDC and B20 `Transfer` events are also emitted and are the simplest thing to index.
- KyberSwap Limit Order is the least work to try: a Stokd user's USDC-for-stock order would sit in a book that Kyber's own router and third-party takers already read. The costs are dependence on Kyber's operator for every fill, an unverified fee, and no evidence that anyone is watching the book for the 8 unrouted tokens.
- ERC-7683, Across and similar cross-chain intent systems depend on relayers who hold the destination token. They do not help with a same-chain token nobody is making a market in.

### Gaps
- I did not verify whether KyberSwap's aggregator routes takers into its limit-order book on Base for these tokens, or what `makerTokenFeePercent: 30` means in percentage terms. The Fee Structure page was not fetched.
- 1inch LOP protocol-level fees, and whether 1inch requires KYB or payment for an Orderbook API key, were not confirmed.
- Aori and Across were not researched. UniswapX's current DutchV3 reactor address on Base was not found (three guessed addresses had no code).
- Whether Uniswap v4 limit-order hooks are deployed and maintained on Base was not checked.

## Key Question 5: What would a minimal custom escrow / RFQ contract look like, and what precedents exist?

### Takeaway
A custom escrow is technically straightforward because the stock tokens are open-transfer B20s with standard ERC-20 behaviour, but it only helps where a counterparty actually holds or can mint the token. For the 325 zero-supply tokens the only possible filler is someone with primary-market access to Coinbase's issuance, so the contract is the easy part and filler recruitment is the hard part.

### Cited Findings
- [LIVE] Any address can currently send, receive and execute transfers of these tokens (blocklist policy 5, nothing paused), and any address is an authorised mint receiver. An escrow contract can therefore hold USDC and receive or forward the stock token without issuer onboarding. — PolicyRegistry `isAuthorized` via [Base public RPC](https://mainnet.base.org)
- [DOCS] Minting is gated by `MINT_ROLE`; the issuer admin can change any policy scope with `updatePolicy`, pause `TRANSFER` independently, and burn from blocked accounts. — [Base B20 spec (Beryl)](https://docs.base.org/base-chain/specs/upgrades/beryl/b20)
- [DOCS] Asset-variant B20 tokens carry "a WAD-precision rebase multiplier applied to all balance reads. Raw balances are stored unchanged". — [Base B20 spec (Beryl)](https://docs.base.org/base-chain/specs/upgrades/beryl/b20)
- [LIVE] Multipliers are not all 1. Coinbase reports SNDKc 8, PMc 1.5588, INFYc 1.0216, SANc 1.0106, NOKc 1.0020, NVDAc 1.000538 and five others slightly above 1; 403 tokens are exactly 1. On-chain `multiplier()` for NVDAc returns 1000537939576369481. — [Coinbase tokenized-stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500); [Base public RPC](https://mainnet.base.org)
- [DOCS] Coinbase's own token description: "Each token initially represents a 1:1 beneficial interest in shares… The applicable share-to-token ratio may change over time to reflect reinvested distributions, fees, taxes, corporate actions, and other adjustments." — [Coinbase tokenized-stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- [DOCS] "Authorized participants, which are institutional market makers, buy the shares"; the tokens "are not accessible to Americans". — [Galaxy Research](https://www.galaxy.com/insights/research/coinbase-tokenized-stocks-base-third-party-issuer-sec-innovation-exemption)
- [LIVE] Precedent contracts deployed on Base: AirSwap SwapERC20 v4.3 (5 bps `protocolFee`), 0x v4 `fillOtcOrder`, 1inch LOP v4. — [Base public RPC](https://mainnet.base.org)

### Inferences
A minimal design consistent with the facts above:
- `createOrder(token, usdcAmount, maxPricePerShare, expiry)`: pull USDC from the user (allowance, or Base Account spend permission) into escrow. Record the cap.
- `fill(orderId, tokenAmount)`: callable by anyone. Require `usdcPaid / tokenAmount <= min(userCap, oraclePrice × multiplier × (1 + tolerance))`, pull the stock token from the filler with `transferFrom`, send it to the user, release USDC to the filler. Allow partial fills.
- `cancel(orderId)` by the user at any time and `refund(orderId)` by anyone after expiry.
- Events `OrderCreated`, `OrderFilled`, `OrderCancelled` give Stokd a native "live trades" feed.

Design points that follow from the evidence:
- The price cap must use share price times the token's multiplier. For SNDKc (multiplier 8) a cap based on the share price alone would be wrong by a factor of 8. Whether `balanceOf` and `transfer` amounts are raw or scaled should be confirmed against the B20 source before writing the check; the docs excerpt is ambiguous on that point.
- Stokd's memory notes say the backend already uses a signed price floor (`QUOTE_SIGNER`). A backend-signed price attestation checked in `fill` is the fastest oracle to ship; an on-chain feed would be stronger but coverage of 400+ equities on Base was not researched here.
- Wrap token transfers in checks for failure: the issuer can pause transfers or blocklist an address, in which case `fill` must revert cleanly and the user must still be able to cancel and recover USDC. USDC refunds never touch the B20 token, so refund cannot be blocked by the stock issuer.
- For minted tokens, likely fillers are existing holders and whoever runs Fermi-style inventory. For zero-supply tokens, a filler has to acquire the token through Coinbase's primary channel first, so fills would be slow (minutes to days) and the order needs a long expiry and a tolerance wide enough to pay the filler for that work.
- Reusing 0x v4 `fillOtcOrder` or AirSwap SwapERC20 instead of custom code trades the oracle cap for an audited contract: the user signs a fixed-price order, and Stokd's backend only co-signs or publishes it when the price is inside its oracle band.
- Precedents from prior knowledge, not re-verified in this session: Hashflow, Native and Swaap are market-maker-signed-quote systems (the maker signs, the taker submits), which is the mirror image of this design; AirSwap and 0x OTC orders are the closest match to "user posts a signed order, any holder fills".

### Gaps
- I could not confirm whether an ordinary eligible Coinbase user can buy a zero-supply stock in the Coinbase app and withdraw the freshly minted token to a Base address, or whether minting is reserved for authorized participants. This decides whether retail fillers are possible at all.
- No sources were fetched for Hashflow, Native or Swaap contract deployments on Base.
- Oracle availability on Base for the long tail of equities (Chainlink or otherwise) is outside this note's research.
- Regulatory treatment of Stokd operating an order-matching venue for tokenized securities was not researched.

## Key Question 6: Is single-sided liquidity bootstrapping realistic?

### Takeaway
It is cheap and technically compatible, and aggregators demonstrably route into tiny, idle Slipstream pools, so a USDC-only buy range would be discoverable by any seller. It does nothing for zero-supply tokens, and for minted tokens it turns the user into a passive bidder exposed to being picked off when the stock moves while the order rests.

### Cited Findings
- [LIVE] The tokens work in concentrated-liquidity AMMs today: 8-decimal B20 stock tokens sit in Aerodrome Slipstream, Uniswap v3 and Uniswap v4 pools (NVDAc has 30 pairs), including for NVDAc whose multiplier is 1.000538. — [DexScreener token-pairs endpoint](https://api.dexscreener.com/token-pairs/v1/base/0xb20000000000000000000078ee7ce2fE4908108C)
- [LIVE] Aggregators index pools with negligible liquidity and no recent volume. ParaSwap, Kyber, OpenOcean and CoW all routed NIOc through pools showing zero 24h volume, one holding only about $31 of USDC. — [ParaSwap prices API](https://api.paraswap.io/prices?srcToken=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913&destToken=0xb2000000000000000000002D2B5dc53c61f1bA06&amount=25000000&srcDecimals=6&destDecimals=8&side=SELL&network=8453&version=6.2); [GeckoTerminal token pools](https://api.geckoterminal.com/api/v2/networks/base/tokens/0xb2000000000000000000002D2B5dc53c61f1bA06/pools)
- [LIVE] Empty initialised pools exist for zero-supply tokens (ADBEc, CRWDc) on factory `0x9CB220581b91b0C83223012FE69688b92aD07a76`, which reports 685 pools and owner `0x42255e3C2d0b71a0b006243148fdF1a71d054cE0`. — [Base public RPC](https://mainnet.base.org)
- [LIVE] Base gas price was 6,000,000 wei (0.006 gwei) and Chainlink ETH/USD read 1,716.19. — `eth_gasPrice` and `latestAnswer()` on feed `0x71041dddad3595F9CEd3DcCFBe3D1F4b0a16Bb70` via [Base public RPC](https://mainnet.base.org)
- [LIVE] Contracts needed are deployed: Uniswap v3 factory `0x33128a8fC17869897dcE68Ed026d694621f6FDfD`, Uniswap v4 PoolManager `0x498581fF718922c3f8e6A244956aF099B2652b2b`, Aerodrome CL factory `0x5e7BB104d84c7CB9B682AaC2F3d509f5F406809A` and position manager `0x827922686190790b37229fd06084350E74485b72`. — [Base public RPC](https://mainnet.base.org)
- [DOCS] Third-party sources describe Aerodrome's Pool Launcher as permissionless pool creation for any token, supporting paired or single-sided deposits. — [IQ.wiki on Aerodrome](https://iq.wiki/wiki/aerodrome-finance) (third-party wiki, search summary; not confirmed in Aerodrome's own docs)
- [DOCS] Aerodrome LPs on USDC-paired stock pools were reported earning three-digit APRs. — [Crypto Briefing](https://cryptobriefing.com/base-stock-market-three-digit-aprs/) (search summary)

### Inferences
- Cost: at 0.006 gwei and ETH at $1,716, even a 5-million-gas pool deployment costs about 0.00003 ETH, roughly five cents, plus a small L1 data fee. A Uniswap v4 pool initialisation is cheaper still because no contract is deployed. The gas figures are my estimates, not measured.
- Mechanics: a position entirely below the current tick holds only USDC and behaves as a resting buy ladder. A seller pushing price down through the range converts it to the stock token. On v3-style pools the position converts back to USDC if price returns upward, so someone must withdraw after the fill; a v4 limit-order hook or a keeper removes that step.
- For a zero-supply token a USDC-only range is inert, because nobody can sell into it until tokens are minted. It would still act as a visible standing bid that an authorized participant could choose to mint against.
- For the 8 minted but unrouted tokens, a small USDC-only range just under the oracle price is the cheapest way to make the token "routable" on every aggregator at once, since routers evidently pick up dust-sized pools. The catch is adverse selection: resting bids are hit when the real price has already fallen, most sharply at the US open after a weekend or overnight gap, because these pools trade 24/7.
- Whoever initialises the pool chooses the starting price. An empty pool initialised at a wrong price is harmless until liquidity arrives, but Stokd should check `slot0` against its oracle before adding to a pool someone else created (four such pools already exist in the sample).
- This is a liquidity-provision activity with Stokd's or users' capital at risk, which is a different product from routing. It fits the hackathon timeline technically; whether it fits the hackathon rules or Stokd's risk appetite is a product decision.

### Gaps
- Whether `createPool` on Aerodrome factory `0x9CB2…7a76` is permissionless, and what Aerodrome charges if anything, was not confirmed from Aerodrome's own documentation.
- I did not measure real gas for pool creation or for minting a position with a B20 token.
- I did not check whether Aerodrome gauges or incentives are available for new stock-token pools, or who created the existing empty pools.
- No data was gathered on realised losses for LPs in thin stock-token pools around market open.
