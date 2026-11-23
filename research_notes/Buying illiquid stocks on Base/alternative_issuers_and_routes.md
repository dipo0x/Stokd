# Alternative tokenized-equity issuers and routes from Base USDC (as of 22 Nov 2026)

Research date: Sunday 22 November 2026. All live quotes were taken between about 22:35 and 23:02 UTC (5:35-6:02pm New York time, US markets closed, about 2.5 hours before the 24/5 token sessions reopen at Sunday 8pm ET). Weekend liquidity is the worst case for every issuer here, so the numbers below are conservative and must be re-tested on a weekday. Every test was a keyless read-only quote; no transactions were sent. Placeholder public addresses were used as quote sender/recipient.

Headline for the report writer:

1. The best executable liquidity for missing tickers is not an AMM pool at all. Ondo's Solana tokens ("...on") are priced by market makers through Jupiter's RFQ system (JupiterZ). For 19 of the 20 sample tickers the quote was 0.05% to 0.46% away from reference at both $25 and $500. The catch: Relay, LI.FI and deBridge cannot reach that liquidity, so it needs two signatures (bridge USDC to Solana, then a Jupiter order signed by a Solana wallet).
2. For a one-signature flow through the Relay path Stokd already has, Backpack Securities tokens on Solana are the best new source (about 0.6-1.05% all-in for NKE and PFE), but only about 94 tickers.
3. Robinhood Chain (chain 4663) has the deepest AMM pools for megacaps ($140k to $1.9m per pool) and LI.FI can route Base USDC into them in one call, but long-tail pools there are thin.
4. xStocks now has by far the widest catalog (1,517 assets, 1,164 US-listed) but, on a Sunday, executable liquidity under 3% for only a handful of the sample tickers. It is not deployed on Base.
5. Coverage of Coinbase's 325 never-minted tickers by ticker match: xStocks 204, Ondo 106-112, Robinhood Chain about 31, Backpack 22, ST0x 3. Ondo plus xStocks plus Backpack together cover 223 of 325; 102 tickers have no equivalent at either Ondo or xStocks.

## 1. Ondo (Ondo Global Markets, now branded "Ondo Stocks"): coverage, chains, mint/redeem, API, liquidity, restrictions

### Takeaway
Ondo is the strongest fallback: roughly 450-490 US stocks and ETFs on Ethereum, BNB Chain and Solana (not Base), and on Solana they are executable at well under 1% through Jupiter's RFQ route without Stokd doing KYC or KYB. Direct mint/redeem and Ondo's own API are gated (KYC'd "Primary Purchaser" with a whitelisted address, API access by request), so the only permissionless route is secondary trading, and on Solana that route is JupiterZ only.

### Cited Findings
- Ondo's docs say there are "450+ assets available"; tokens are "currently available on Ethereum, BSC, and Solana", select tokens can be bridged to HyperEVM and Robinhood Chain, other chains "coming soon". Base is not listed. — [Ondo Stocks overview](https://docs.ondo.finance/ondo-global-markets/overview); chain list repeated on [transferability page](https://docs.ondo.finance/ondo-stocks/transferability.md)
- LI.FI's public token index (fetched 22 Nov 2026) contains 488 Ondo-pattern tokens on Ethereum, 485 on BNB Chain, 484 on Solana, 35 on HyperEVM, 2 on Arbitrum (HOODon, TSLAon) and 0 on Base. — [LI.FI tokens API](https://li.quest/v1/tokens?chains=1,56,8453,42161,4663,999,5000,57073,10,143,1151111081099710)
- Older press counts are stale relative to the docs: "more than 260" assets and $1bn TVL in roughly May 2026. — [Yahoo Finance](https://finance.yahoo.com/markets/crypto/articles/ondo-global-markets-tops-1b-103215556.html)
- Mint/redeem: "Minting and burning are instant", settle in one atomic transaction; minting has no fee, redemption costs 0.05% (5 bps); quoted prices may differ slightly from underlying trade prices with the difference kept by Ondo. No minimum stated, fractional allowed. — [Ondo Stocks overview](https://docs.ondo.finance/ondo-global-markets/overview)
- Direct access is gated: to buy or sell through the platform you "must complete the Ondo Stocks know-your-customer (KYC) onboarding process". — [Ondo Stocks overview](https://docs.ondo.finance/ondo-global-markets/overview)
- Ondo API: access is by request (contact onboarding@ondo.finance); it is described as designed for infrastructure providers such as wallets, exchanges and fintech apps. Flow: the "Primary Purchaser" requests a mint attestation from the API, then sends the attestation signature plus a USD stablecoin to the `IGMTokenManager` contract, which mints atomically to "their whitelisted address"; redemption mirrors it. Chains: Ethereum, BSC, Solana (ERC-20 on EVM, SPL Token-2022 on Solana). The API also exposes Alpaca's Instant Tokenization Network (ITN). — [Ondo API reference overview](https://docs.ondo.finance/api-reference/overview.md)
- The docs index lists attestation endpoints ("request a mint or redeem attestation", "request a soft attestation quote"), limits, market status, price streaming and a limit-order contracts guide. — [Ondo docs index](https://docs.ondo.finance/llms.txt)
- Eligibility: persons in listed jurisdictions "are prohibited from subscribing for, acquiring or redeeming Ondo Stocks"; the list includes the United States, Canada, Russia, Belarus, Iran, Cuba, Syria, Venezuela, Myanmar and others. US persons under Regulation S are barred. EEA, UK, Brazil, Hong Kong, Malaysia, Singapore and Switzerland residents must meet investor-category tests (individuals in Switzerland are not eligible). — [Ondo eligibility](https://docs.ondo.finance/ondo-stocks/eligibility.md)
- Secondary buyers: are treated as representing that they are not "Prohibited Persons"; redeeming requires passing issuer KYC, so "secondary buyers may not meet KYC requirements and so may be unable to redeem"; the issuer does not guarantee a secondary market or its liquidity. — [Ondo secondary-market restrictions](https://docs.ondo.finance/ondo-stocks/secondary-market-restrictions.md)
- Transferability: tokens are "transferable outside the US" subject to "certain jurisdictional and other restrictions"; described as "transferrable and DeFi compatible". — [Ondo transferability](https://docs.ondo.finance/ondo-stocks/transferability.md), [overview](https://docs.ondo.finance/ondo-global-markets/overview)
- On Solana the tokens are Token-2022 mints with both a mint authority and a freeze authority set (example ADBEon, mint `12Rh6JhfW4X5fKP16bbUdb4pcVCKDHFB48x8GG33ondo`, 31 holders, about $4.2k on-chain supply). — [Jupiter token search](https://lite-api.jup.ag/tokens/v2/search?query=ADBEon)
- Hours: "They generally trade 24/5, but there are exceptions"; a select set trades in an Off-Hours session on weekends and US holidays. — [Ondo Stocks overview](https://docs.ondo.finance/ondo-global-markets/overview). Jupiter's docs give the 24/5 window as Sunday 8pm ET to Friday 8pm ET and name the 24/7 subset as SPYon, QQQon, NVDAon, TSLAon, GOOGLon, CRCLon. — [Jupiter tokenized stocks docs](https://docs.jup.ag/user-docs/trade/spot/tokenized-stocks.md)
- How Solana liquidity works: Ondo Stocks "use a just-in-time (JIT) liquidity mechanism, with liquidity provided on demand through Request-for-Quote (RFQ) rather than a standard AMM pool"; Ondo Stocks trade only against USDC; "trading on Jupiter itself does not require KYC, but some issuers require KYC" (for direct redemption). — [Jupiter tokenized stocks docs](https://docs.jup.ag/user-docs/trade/spot/tokenized-stocks.md)
- Live test, Jupiter Ultra order endpoint (RFQ-capable), USDC to token, router `jupiterz`, quote for $25 and $500 (identical percentage at both sizes): ADBEon -0.46%, JPMon -0.10%, CRWDon -0.33%, COSTon -0.09%, BACon -0.12%, DISon -0.25%, MAon -0.21%, UNHon -0.18%, NKEon -0.05%, PFEon -0.10%, Ton -0.27%, UBERon -0.42%, SHOPon -0.42%, SNOWon -0.24%, WMTon -0.18%, KOon -0.05%, XOMon -0.26%, PYPLon -0.25%, CSCOon -0.23%, Von -0.09%. The response reports `feeBps: 10` and `gasless: true`. — [Jupiter Ultra order API, 22 Nov 2026](https://lite-api.jup.ag/ultra/v1/order?inputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&outputMint=12Rh6JhfW4X5fKP16bbUdb4pcVCKDHFB48x8GG33ondo&amount=25000000)
- The same endpoint intermittently returned this error for the same tokens minutes apart (JPMon, PYPLon, CSCOon, Von): "Ondo tokens are only available via JupiterZ. Trading is not available outside of market hours. There is a minimum trade size of $1." — [Jupiter Ultra order API, 22 Nov 2026](https://lite-api.jup.ag/ultra/v1/order?inputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&outputMint=E5Gczsavxcomqf6Cw1sGCKLabL1xYD2FzKxVoB4ondo&amount=25000000)
- The 24/7-subset tokens quoted wider on Sunday: NVDAon -4.23%, SPYon about -0.95%. — [Jupiter Ultra order API, 22 Nov 2026](https://lite-api.jup.ag/ultra/v1/order)
- The legacy Jupiter swap quote (AMM-only) sees almost nothing for Ondo tokens: ADBEon "No routes found"; JPMon $25 priced 519% above reference, COSTon 205%, UBERon 238%, all via a thin Manifest order book. — [Jupiter swap v1 quote, 22 Nov 2026](https://lite-api.jup.ag/swap/v1/quote)
- Jupiter Ultra: "5-10 bps swap fee"; swaps routed through JupiterZ are gasless because the market maker pays; JupiterZ has "20+ market makers"; the Metis (legacy) API "does not support RFQ access"; integrators can add their own fee; flow is `/order` (returns transaction), user signs, `/execute` (Jupiter broadcasts). The page also says Ultra is no longer actively maintained and has been superseded by "Swap V2". — [Jupiter developer docs, Ultra](https://developers.jup.ag/docs/ultra)
- Cross-chain aggregators cannot reach Ondo's Solana RFQ liquidity. Relay quote Base USDC to ADBEon/JPMon/CRWDon/COSTon/DISon on Solana: `NO_SWAP_ROUTES_FOUND` at both sizes. — [Relay quote API, 22 Nov 2026](https://api.relay.link/quote). LI.FI: "No available quotes" with paths filtered for 44-97% price impact. — [LI.FI quote API, 22 Nov 2026](https://li.quest/v1/quote). deBridge: `OUTPUT_TOKEN_NOT_TRADABLE` for ADBEon on Solana. — [deBridge DLN quote API, 22 Nov 2026](https://dln.debridge.finance/v1.0/dln/order/quote)
- Ondo on EVM AMMs is mostly empty for long-tail names. DexScreener top pool liquidity on BNB Chain: DISon $52.6k (PancakeSwap, USDT), NKEon $1.1k, KOon $312, JPMon $235, and $0 for ADBE, CRWD, COST, BAC, V, MA, UNH, PFE, T, UBER, SHOP, SNOW, PYPL, CSCO, WMT, XOM. No Ethereum pools were returned for any of the 20. — [DexScreener token API, 22 Nov 2026](https://api.dexscreener.com/tokens/v1/bsc/0xeEe9eeE593cB8f7946260B4066CBa7907f40ACFa)
- Relay Base USDC to Ondo on BNB Chain (single origin signature): DISon -0.77% at $25 and -0.78% at $500 (works); ADBEon -4.03% at $25 and rejected at $500 (swap impact -96%); JPMon -16.5% at $25; COSTon -19.4% at $25; CRWDon rejected (-90%). To Ethereum: JPMon -11.3% and CRWDon -6.1% at $25, all $500 quotes rejected for 51-88% impact. — [Relay quote API, 22 Nov 2026](https://api.relay.link/quote)
- Ondo coverage of Coinbase's list by ticker match: 175 of 415 Coinbase tickers (Solana index), of which 106 are among the 325 Coinbase tokens with zero supply; 183 and 112 using the Ethereum index. — computed from [Coinbase tokenized stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500) and [LI.FI tokens API](https://li.quest/v1/tokens?chains=1,56,1151111081099710)

### Inferences
- All-in cost of the two-step Ondo route for $25-$500 should be roughly 0.2-0.7% in 24/5 hours: Relay bridge Base USDC to Solana USDC (measured 0.12% at $25, 0.04% at $500, see section 5) plus the JupiterZ quote (0.05-0.46% measured, already at or near net of Jupiter's 10 bps). This is far inside the 3% target.
- Quotes without a `taker` are indicative. The intermittent "not available outside of market hours" errors on a Sunday suggest weekend execution of the 24/5 tokens is unreliable or unavailable; the app should gate the Ondo route on the 24/5 window and fall back to a queued order or a message.
- Because Ondo's Solana liquidity is RFQ-only, any integration through Relay's Solana swap leg (which evidently uses AMM routing) will fail for Ondo regardless of time of day. The Solana leg has to be a direct Jupiter Ultra (or its Swap V2 successor) call signed by a Solana key the user controls.
- Requesting Ondo's own API would not help Stokd: the mint flow needs a KYC'd Primary Purchaser with a whitelisted address, which conflicts with "users are not individually KYC'd".
- The DISon BNB Chain result shows that a few Ondo tokens do have real AMM pools on BNB Chain reachable by Relay in one signature, but this is the exception.

### Gaps
- Not verified by execution: whether a JupiterZ Ondo order actually fills for a $25 trade, and whether any geo or wallet screening is applied at `/execute`. No transaction was sent.
- Weekday (market-hours and overnight-session) quotes were not taken; all data is from a Sunday.
- Whether the quoted `outAmount` is net of the 10 bps Ultra fee was not confirmed from documentation.
- Whether `lite-api.jup.ag` (keyless) will remain available, and whether "Swap V2" exposes JupiterZ/Ondo liquidity keylessly, was not checked.
- Whether Ondo's partner API requires KYB or a commercial agreement is not stated in the public docs.
- Whether 1inch, CoW, OKX or other EVM aggregators carry Ondo RFQ liquidity on Ethereum/BNB Chain was not tested (those APIs need keys). Only AMM pools were measured on EVM.
- No source found for any planned Ondo deployment on Base.

## 2. Backed xStocks (Kraken/Payward): catalog, chains, Base, liquidity, API, CCIP

### Takeaway
xStocks has the widest catalog of any issuer (1,517 assets, 1,164 with US-listed underlyings, on 12 networks) and uses Chainlink CCIP to move tokens between chains, but Base is not one of them and there is no public mint or RFQ for apps: issuance needs an onboarded Backed account and API key. On-chain liquidity for anything outside the top names was poor on the test day, both on Solana and on EVM chains.

### Cited Findings
- The public catalog API returned 1,517 assets across 16 pages on 22 Nov 2026. Underlying exchange country: US 1,164, GB 100, HK 81, DE 40, FR 27, IT 13, ES 11, NL 10, FI 5, BE 3, others 3, unspecified 60. Trading mode: "TwentyFourFive" 1,202, "MarketHours" 223, "Regular" 91. Eight assets were flagged halted. — [xStocks public assets API](https://api.xstocks.fi/api/v2/public/assets?page=0)
- Deployments per the same API: Ethereum, BNB Chain, Solana, TON, Ink, X Layer and Optimism (all 1,517), Monad (1,516), Mantle (1,510), HyperEVM (1,489), Arbitrum (1,488), Tron (75). No deployment has chain id 8453; Base is absent. — [xStocks public assets API](https://api.xstocks.fi/api/v2/public/assets?page=0)
- All 20 sample tickers exist as xStocks (ADBEx, JPMx, CRWDx, COSTx, BACx, DISx, Vx, MAx, UNHx, NKEx, PFEx, Tx, UBERx, SHOPx, SNOWx, PYPLx, CSCOx, WMTx, KOx, XOMx). — [xStocks public assets API](https://api.xstocks.fi/api/v2/public/assets?page=0)
- Every asset lists `allowedOperations: ["Issuance","Redemption","Bridge"]`, per-chain stablecoins usable for issuance/redemption (USDC on most chains, plus PYUSD, USDG, USDT on Ethereum, USDG on Solana and X Layer, USDT on TON), a `supportsAtomicSwaps` flag (true on all chains except most of Arbitrum), and order limits per session: `minOrderFiatValue: 1000` for nearly every asset and `maxOrderFiatValue: 0` in the "closed" period. Units are not stated. — [xStocks public assets API](https://api.xstocks.fi/api/v2/public/assets?page=0)
- Bridging is Chainlink CCIP: the public bridges endpoint lists every network's bridge as `managedBy: "ChainlinkCCIP"` with about 1,520-1,556 products each; networks are Solana, Ethereum, BNB Chain, Arbitrum, HyperEVM, Ink, X Layer, Optimism, Monad, Mantle. Base is not a source or destination. — [xStocks public bridges API](https://api.xstocks.fi/api/v2/public/bridges)
- API access: "Public endpoints are available without authentication." Everything else: "Authentication is handled via API key, generated through the Backed platform under Settings → API." Client endpoints cover registered (whitelisted) wallets via challenge-and-verify, limits, trades, xChange firm and soft RFQs, issuance/redemption sweeping wallets and a fee schedule. Clients are described as onboarded organizations with a Backed account; integrators use public data. — [xStocks API docs](https://docs.xstocks.fi/apis/openapi)
- xChange (launched March 2026): "a new onchain trading engine designed to power the seamless exchange of xStocks across Ethereum and Solana"; atomic settlement ("Trades either complete in full at the quoted price or do not execute"); "xChange operates 24/5"; "more than 70 tokenized equities" at launch. — [Kraken blog](https://blog.kraken.com/product/xstocks/introducing-xchange)
- Press summaries (search snippets, not opened): xChange liquidity is reachable through the 1inch Swap API; xStocks on Mantle went live 7 May 2026 with "issuer-direct minting and redemption via Atomic RFQ"; the 0x Swap API added xStocks on Ethereum on 29 May 2026 with xStocks blocked by default so integrators must opt in. — [The Block](https://theblock.co/news/markets/2026-03-05-kraken-unified-execution-layer-xstocks-tokenized-equities-xchange-392466), [Payward press release](https://www.payward.com/press-release/xstocks-on-mantle), [0x blog](https://0x.org/post/tokenized-equities-xstocks)
- Restrictions: "xStocks are not registered under the U.S. Securities Act and are not available in the United States or to U.S. persons"; "Geo restrictions apply". — [Kraken blog](https://blog.kraken.com/product/xstocks/introducing-xchange). Prohibited and restricted country list is in the issuer's legal documentation. — [xStocks docs](https://docs.xstocks.fi/)
- xStocks Alliance: described in the docs as uniting exchanges, chains and DeFi protocols to promote interoperability and liquidity across venues; member list is on xstocks.fi. — [xStocks docs](https://docs.xstocks.fi/)
- Recent expansion: "Kraken parent Payward adds 200 tokenized UK and European equities to xStocks offering" (11 Nov 2026). — [The Block](https://theblock.co/news/business/2026-11-11-kraken-parent-payward-adds-200-tokenized-uk-and-european-equities-to-xstocks-offering-437837)
- Live test, Solana, Jupiter Ultra (best of RFQ and AMM), $25 / $500, Sunday: KOx +0.27% / +0.03%; XOMx -0.34% / -1.15%; UNHx +0.37% / -1.01%; WMTx -0.95% / -4.92%; CRWDx -0.78% / -51.8%; JPMx -2.04% / -5.53%; MAx -3.50% / -5.18%; Vx -7.0% / -15.0%; UBERx -6.8% / -30.6%; PFEx -7.7% / -33.5%; BACx -20.3% / -30.5%; CSCOx -5.0% / -91%; ADBEx -51% / -76%; PYPLx -67% / -95%; SNOWx -99.99%; no quote at all for COSTx, DISx, NKEx, Tx, SHOPx. All routed through AMMs (`metis`), none through RFQ. — [Jupiter Ultra order API, 22 Nov 2026](https://lite-api.jup.ag/ultra/v1/order)
- Jupiter token data confirms the thin pools: JPMx liquidity $780, CRWDx $47, BACx $666, Vx $1,529, UNHx $3,318, WMTx $5,740, XOMx $8,511, KOx $92,181 (KOx 24h volume about $72k). — [Jupiter token search](https://lite-api.jup.ag/tokens/v2/search?query=KOx)
- Relay, Base USDC to xStocks on Solana in one origin signature: KOx -1.01% ($25) / -0.67% ($500); XOMx -0.79% / -1.44%. — [Relay quote API, 22 Nov 2026](https://api.relay.link/quote)
- xStocks on EVM chains from Base: Relay returned `NO_SWAP_ROUTES_FOUND` for ADBEx and JPMx on Arbitrum, Optimism, HyperEVM, Ink, Mantle and Monad; on BNB Chain JPMx was -8.9% at $25 and rejected at $500 (-65%), ADBEx rejected (-89%). LI.FI returned no usable quote on any of those chains. — [Relay quote API](https://api.relay.link/quote), [LI.FI quote API](https://li.quest/v1/quote), 22 Nov 2026
- deBridge, Base USDC to JPMx on Solana: about $23.75 out for $25 (-5%) and $469 for $500 (-6.2%). — [deBridge DLN quote API, 22 Nov 2026](https://dln.debridge.finance/v1.0/dln/order/quote)
- Coverage of Coinbase's list by ISIN match: 278 of 415 Coinbase tickers have an xStock, including 204 of the 325 with zero Coinbase supply. — computed from [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500) and [xStocks API](https://api.xstocks.fi/api/v2/public/assets?page=0)

### Inferences
- Stokd's existing Relay to Solana xStocks route is fine for the handful of names with real pools (KO, XOM, UNH, WMT at small size) and useless for most of the other ~1,100 US tickers; the catalog is wide but the on-chain depth is not.
- CCIP cannot "bring an xStock to Base" today because Base is not a configured lane; and even if a token were bridged, there would be no Base pool to price it.
- The xChange atomic RFQ is the mechanism that could make the long tail tradable at near-NAV, but as documented it is reached either as an onboarded Backed client (API key, registered wallets) or indirectly through aggregators such as 1inch/0x during 24/5 hours. On a Sunday the catalog itself reports the "closed" period with a maximum order of 0, which is consistent with the AMM-only quotes observed.
- The `minOrderFiatValue: 1000` field, if denominated in dollars, would make direct issuance irrelevant for $25-$500 retail buys even for an onboarded client.

### Gaps
- Kraken's acquisition of Backed was not re-verified in this session; sources seen describe xStocks as a Kraken/Payward offering, but I did not open a primary announcement of the acquisition.
- Whether xChange RFQ liquidity appears in Jupiter Ultra, 1inch or 0x quotes for long-tail xStocks during 24/5 hours was not testable on a Sunday. This is the single most important weekday re-test.
- Units of `minOrderFiatValue` (cents vs dollars) are undocumented in the pages retrieved.
- Whether a Backed client account requires KYB was not stated explicitly in the retrieved docs (it is implied by "onboarded organizations").
- No source found for a planned Base deployment.

## 3. Other issuers and venues: backed tokens vs synthetics, chains, tickers, permissionless liquidity

### Takeaway
Three sources beyond Ondo and xStocks have real, permissionlessly reachable liquidity today: Backpack Securities tokens on Solana, Robinhood Stock Tokens on Robinhood Chain, and ST0x wrapped tokens on Base itself. Dinari still needs KYB, Superstate is allowlisted, Remora had no executable liquidity, and the perp venues (Hyperliquid HIP-3, Ostium, Avantis, Injective) are synthetic exposure, not ownership.

### Cited Findings

Backpack Securities (Solana, 1:1 backed):
- Backpack Securities launched in June 2026; tokenized securities "issued by Backpack use onchain settlement and trade 24/7 through supported Solana markets"; each token is "redeemable 1:1 for the underlying share held through Backpack Securities"; tokenization partner is Sunrise. — [The Block](https://www.theblock.co/news/business/2026-06-02-backpack-launches-securities-platform-blending-traditional-and-tokenized-stock-trading-403328), [Backpack explainer](https://learn.backpack.exchange/articles/solana-explainer-backpack-securities)
- Search-snippet claims (single outlet, not opened): roughly 200 tokenized stocks listed by September 2026; over $1bn DEX volume in July 2026 with 73% issuer-level share. — [Crypto Briefing](https://cryptobriefing.com/backpack-tokenized-stocks-dex-volume-growth/)
- LI.FI's Solana index lists 94 "Backpack Securities" tokens, including COST, NKE, PFE, SHOP, JNJ, IBM, BA, UPS, ABNB, DELL, LMT, BLK, ICE, CMG, MNST, LUV, plus ANT, SPCX and CBRS. — [LI.FI tokens API](https://li.quest/v1/tokens?chains=1151111081099710)
- Listed by Jupiter as one of five tokenized-stock issuers (Backpack, xStocks, Ondo, PreStocks, Tessera). — [Jupiter docs](https://docs.jup.ag/user-docs/trade/spot/tokenized-stocks.md)
- Live test, Jupiter Ultra, $25 / $500, all AMM-routed: NKE -0.17% / -0.35%; SHOP -0.13% / -0.40%; PFE -0.32% / -0.58%; COST -1.07% / -1.19%; AAPL -1.23% / -1.28%; NVDA -3.68% / -3.60%. — [Jupiter Ultra order API, 22 Nov 2026](https://lite-api.jup.ag/ultra/v1/order)
- Relay, Base USDC to Backpack token on Solana, one origin signature: NKE -1.00% ($25) / -0.60% ($500); PFE -1.05% / -0.73%. — [Relay quote API, 22 Nov 2026](https://api.relay.link/quote)
- Coverage: 63 of 415 Coinbase tickers, 22 of the 325 zero-supply ones (ABNB, BA, BROS, CHWY, DELL, DNUT, FLY, FWDI, GPRO, IBM, IONQ, LUV, MNST, NKE, OPNW, RIOT, RUM, SNAP, SPHR, TKO, UPS, WULF). — computed from [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500) and [LI.FI tokens API](https://li.quest/v1/tokens?chains=1151111081099710)

Robinhood Stock Tokens (Robinhood Chain, chain id 4663):
- Robinhood Chain mainnet went live 1 July 2026. It is "a permissionless, Ethereum-compatible, Layer-2 blockchain"; chain id 4663; gas in ETH; bridging via "the canonical Arbitrum bridge or partner bridging routes". — [Robinhood support](https://robinhood.com/us/en/support/articles/robinhood-chain-mainnet/), [The Block](https://theblock.co/news/business/2026-07-01-robinhood-chain-goes-live-mainnet-alongside-24-7-tokenized-stocks-lighter-perps-planned-crypto-agentic-trading-406918)
- Stock Tokens are tokenised debt securities issued by Robinhood Assets (Jersey) Limited giving economic exposure with no legal or beneficial rights in the underlying; not offered to US persons; also restricted in Canada, the UK, Switzerland (The Block adds the UAE and sanctioned jurisdictions); eligible users in "more than 120 countries"; trading 24/7; spot venues named are Uniswap, Rialto, Lighter, 1inch and Arcus. — [Robinhood support](https://robinhood.com/us/en/support/articles/robinhood-chain-mainnet/), [The Block](https://theblock.co/news/business/2026-07-01-robinhood-chain-goes-live-mainnet-alongside-24-7-tokenized-stocks-lighter-perps-planned-crypto-agentic-trading-406918)
- "Over 90" onchain Stock Tokens launched July 2026; Robinhood states each is 1:1 backed by shares at a licensed custodian; eligible holders can request redemption after identity checks; canonical-bridge withdrawals have a seven-day challenge period; LayerZero/Stargate is a listed rail; CertiK notes public data "does not yet show sustained demand" for Stock Tokens. — [CertiK](https://www.certik.com/blog/robinhood-chain-onchain-capital-market)
- Both Relay and LI.FI list chain 4663 as a live mainnet. — [Relay chains API](https://api.relay.link/chains), [LI.FI chains API](https://li.quest/v1/chains?chainTypes=EVM,SVM)
- DexScreener top-pool liquidity / 24h volume on Robinhood Chain (22 Nov 2026): SPCX $1.91m / $256k; CRCL $1.74m / $139k; NVDA $1.63m / $989k; QQQ $1.53m / $364k; USO $1.51m / $51k; GOOGL $582k / $468k; MSTR $571k / $3k; AMZN $465k / $84k; GME $399k / $38k; SPY $319k / $1.68m; TSLA $261k / $211k; COIN $250k / $28k; META $240k / $104k; COST $164k / $32k; AAPL $140k / $325k; PFE $13k / $129; SHOP $8.7k / $1.3k; XOM $752 / $11; CRWD no pool returned. Pools are on Uniswap or Aerodrome, quoted in USDG, WETH, SPY or CRCL. — [DexScreener token API](https://api.dexscreener.com/tokens/v1/robinhood/0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC)
- LI.FI, Base USDC to Robinhood Chain stock token in one quote (tool `lifiIntents`, about 4 s estimated), input valued $25.11 / $502.11 by LI.FI: AAPL $24.77 / $499.79; NVDA $24.75 / $496.33; TSLA $24.73 / $499.14; SPCX $24.65 / $497.18; PFE $24.61 / $493.29. Fee line items $0.27 at $25 and about $1.47 at $500. — [LI.FI quote API, 22 Nov 2026](https://li.quest/v1/quote)
- Relay bridges to Robinhood Chain (Base USDC to USDG -0.13% at $25, -0.04% at $500; to ETH -0.41% / -0.33%) but returned `UNSUPPORTED_CURRENCY` for the stock tokens themselves (PFE, TSLA, SPCX, CRWD, XOM). — [Relay quote API, 22 Nov 2026](https://api.relay.link/quote)
- Relay's currency search on chain 4663 returns many look-alike tokens with stock tickers (multiple "AAPL", "TSLA", "AAPLCAT", "USEDTESLA" etc.), none marked verified. — [Relay currencies API](https://api.relay.link/currencies/v2)
- Coverage by symbol match against LI.FI's 4663 index (tokens priced above $3): 68 of 415 Coinbase tickers, 31 of the 325 zero-supply ones (AMAT, APLD, BA, CELH, CLSK, CRWD, DDOG, DELL, ELF, F, FLNC, GLW, GT, INTU, IONQ, LUNR, MDB, NNE, NOW, NVTS, PENG, PR, QBTS, RDW, RGTI, SMCI, UPS, USAR, XOM, ZM, ZS). — computed from [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500) and [LI.FI tokens API](https://li.quest/v1/tokens?chains=4663)

ST0x (Base, wrapped 1:1 tokens such as wtNVDA):
- ST0x is "a real-world asset tokenisation platform built on Base" issuing onchain representations of equities, ETFs and commodity trusts; wtNVDA is "the wrapped, freely transferable representation" tradable at any hour; DefiLlama shows about $17k onchain AUM for wtNVDA. — [DefiLlama](https://defillama.com/rwa/asset/wtnvda), [DexScreener](https://dexscreener.com/base/0xfb5b41acdba20a3230f84be995173cfb98b8d6e7)
- LI.FI's Base index lists 40 ST0x tokens: wtSPYM, wtCOIN, wtSGOV, wtMSTR, wtNVDA, wtSPCX, wtQQQM, wtDRAM, wtSKHY, wtIAU, wtTSM, wtCEG, wtBABA, wtTSLA, wtSIVR, wtPPLT, wtCRCL, wtAMZN, wtARKK, wtBMNR, wtVWO, wtAAPL, wtPTY, wtAMAT, wtAMD, wtASML, wtAVGO, wtGOOGL, wtHOOD, wtINTC, wtLLY, wtLRCX, wtMSFT, wtMU, wtORCL, wtSMCI, wtTQQQ, wtTTWO, wtSPY (plus tCOIN). — [LI.FI tokens API](https://li.quest/v1/tokens?chains=8453)
- DexScreener top-pool liquidity on Base: wtSPYM $51.8k, wtCOIN $22.9k, wtMSTR $15.0k, wtNVDA $3.1k, wtSGOV $2.8k, wtQQQM $1.3k, wtIAU $944, wtSPCX $855, wtDRAM $818, wtSKHY $732; none for wtTSM or wtCEG. — [DexScreener token API](https://api.dexscreener.com/tokens/v1/base/0xFb5B41acdbA20a3230F84BE995173CFb98b8D6E7)
- Relay same-chain quote Base USDC to wtNVDA: -0.10% at $25, -0.35% at $500. wtHOOD returned an output valued at $0 (no usable price). — [Relay quote API, 22 Nov 2026](https://api.relay.link/quote)
- Coverage: 23 of 415 Coinbase tickers, only 3 of the zero-supply ones (AMAT, CEG, SMCI). — computed from [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500) and [LI.FI tokens API](https://li.quest/v1/tokens?chains=8453)

Dinari dShares:
- Dinari's docs (as quoted in search results, pages not opened) say production requires the integrating business to "complete KYB", and US-customer support needs "additional Business Verification (KYB) requirements for your company and a signed supplemental partner agreement" plus API v2. — [Dinari docs](https://docs.dinari.com/), [Dinari docs, US customers](https://docs.dinari.com/docs/us)
- On 4 Aug 2026 Dinari launched 724 tokenized US stocks (the S&P 500) for US self-custody wallets using USDC, on Ethereum, Avalanche, Arbitrum and Base, with Sei and Solana to follow. — [The Block](https://www.theblock.co/news/markets/2026-08-04-dinari-tokenized-sp-500-stocks-self-custody-wallets-using-usdc-410588)
- LI.FI's Base index contains no Dinari-named or ".d" tokens; on Arbitrum only Dinari's USD+ appears. — [LI.FI tokens API](https://li.quest/v1/tokens?chains=8453,42161)

Remora rStocks (Solana):
- DefiLlama lists rStocks as stock-backed and permissionless. — [DefiLlama](https://defillama.com/rwa/platform/remora-markets)
- LI.FI's Solana index lists 10 rStocks (TSLAr, NVDAr, SPYr, MSTRr, CRCLr and five metals). Jupiter Ultra quotes for TSLAr, MSTRr, CRCLr and CPERr returned zero output or "Failed to get quotes". — [LI.FI tokens API](https://li.quest/v1/tokens?chains=1151111081099710), [Jupiter Ultra order API, 22 Nov 2026](https://lite-api.jup.ag/ultra/v1/order)

Superstate Opening Bell, Securitize, Binance bStocks, Swarm:
- Superstate Opening Bell tokens are the actual SEC-registered share; "Users must go through KYC checks before accessing shares"; 3 assets, about $18.5m in one dataset. — [Blockworks](https://blockworks.co/news/nasdaq-on-solana-opening-bell-sol-strategies), [Sentora/DL Research report](https://assets.dlnews.com/dlresearch/Sentora_Tokenized-Equities-report.pdf)
- Securitize launched 1:1-backed tokenized stocks on 8 Oct 2026 "starting with Apple, Nvidia, Strategy and more" (headline only; URL indicates Solana). — [The Block](https://theblock.co/news/markets/2026-10-08-securitize-launches-tokenized-us-stocks-solana-418043)
- Binance bStocks: 1:1-backed BEP-20 tokens on BNB Chain created when a Binance user converts shares they hold; first five were Nvidia, Tesla, Circle, Micron, Sandisk (June 2026); non-US. — [BNB Chain blog](https://bnbchain.org/en/blog/introducing-bstocks-on-bnb-chain-trade-24-7-with-zero-fees-deploy-across-defi-protocols-with-full-self-custody), [The Defiant](https://thedefiant.io/converge/tradfi-and-fintech/binance-launches-bstocks-tokenized-us-equities-24-7-onchain-trading)
- Swarm planned nine tokenized equities on Plasma, issued under the EU Prospectus Regulation. — [The Defiant](https://thedefiant.io/swarm-to-launch-tokenized-stocks-on-plasma-mainnet)
- Market share context: Ondo, Binance and xStocks controlled about 77% of tokenized equities by mid-August 2026. — [The Block](https://theblock.co/news/defi/2026-08-17-tokenized-equities-triple-market-share-ondo-binance-xstocks-dominate-411996)

Synthetic exposure (perpetual futures, not ownership, no token delivered):
- Hyperliquid HIP-3: any builder staking 500,000 HYPE can launch perp markets; contracts settle in stablecoin, not shares; trade.xyz holds roughly 91-94% of HIP-3 open interest; off-hours prices rely on oracle and funding mechanics. — [The Block](https://www.theblock.co/news/defi/2026-07-13-hyperliquid-hip-3-markets-surge-50-perp-volume-onchain-stock-trading-grows-408064), [Nansen](https://nansen.ai/post/what-is-hip-3-hyperliquid)
- Ostium (Arbitrum): stock perps with Nasdaq data since May 2026; DefiLlama lists NVIDIA, Micron, Amazon, Alphabet, Strategy, Circle, Broadcom and others. — [The Block](https://www.theblock.co/news/business/2026-05-18-ostiums-onchain-perpetuals-exchange-nasdaq-data-401743), [DefiLlama](https://defillama.com/rwa/perps/venue/ostium?view=information)
- Avantis (Base): perps on crypto, forex, metals, equities and commodities; single-name equities were a roadmap item for 2H 2025 to early 2026 (source may be stale). — [Binance Research](https://www.binance.com/research/projects/avnt)
- Injective iAssets: synthetic trackers traded as perpetual futures on Helix; about 135 RWA perp markets as of mid-October 2026 per one outlet. — [Crypto Briefing](https://cryptobriefing.com/injective-nearly-half-markets-tokenized-assets/)

### Inferences
- Backpack is the best addition to Stokd's existing one-signature Relay flow: same destination chain and same mechanism as the xStocks route already built, materially better depth on the names it has, but it only adds about 22 of the zero-supply tickers.
- Robinhood Chain is attractive for megacaps and SPCX (deep pools, LI.FI one-call routing, about 0.5-2% all-in), but most of those megacaps already have Coinbase liquidity on Base, and its long-tail pools (XOM $752, SHOP $8.7k, PFE $13k) are too thin. A thin pool can also be badly mispriced: the SHOP pool price ($127.06) was about 15% below Jupiter's SHOPon reference ($149.40) at the same time.
- Symbol-matching on Robinhood Chain is unsafe because of impostor tokens. Any integration must pin contract addresses from Robinhood's official list, not from a search.
- ST0x is same-chain and trivially integrable but adds almost nothing for the missing tickers (3 of 325).
- Dinari remains ruled out on the user's own criteria (KYB) regardless of price; the earlier $2,000/month figure was not re-verified.
- Perp venues cannot satisfy "buy an equivalent token": they give leveraged synthetic exposure with funding costs and no transferable share token. They would be a different product.

### Gaps
- Backpack token eligibility rules, transfer restrictions (Token-2022 freeze or allowlist) and the full current list (press says about 200, the index shows 94) were not verified from Backpack's own documentation.
- Robinhood Stock Token contract design (allowlist, blocklist, pausable) was not confirmed from a primary source; CertiK's piece does not describe it. Free transferability is implied by Uniswap pools and Pendle PT/YT wrappers in the token index but not documented in what I retrieved.
- Robinhood's official token/address list was not retrieved; coverage counts there are symbol matches and may include impostors.
- No reliable sources retrieved in this session for Gemini's tokenized stocks, StableStock, MyStonks, Block Street, Aster stock perps, or Jarsy liquidity; they are unassessed, not ruled out.
- Dinari's current API pricing is not public; no price sheet was found.
- Current Avantis and Ostium equity market lists were not verified from the venues themselves.
- Binance bStocks DEX liquidity on BNB Chain was not measured.

## 4. Private-company and pre-IPO tokens (Anthropic, OpenAI, SpaceX)

### Takeaway
PreStocks on Solana is the only pre-IPO issuer with liquidity I could execute against: about 1-2.7% impact at $25-$500 on Jupiter, and reachable from Base USDC in one Relay signature. Note that market data now treats SpaceX (SPCX) and Anthropic (ANT) as Nasdaq-listed underlyings, so "equivalents" for those two also exist as ordinary stock tokens at xStocks, Backpack and Robinhood.

### Cited Findings
- PreStocks: SPV-backed spot tokens on Solana integrated with Jupiter and Meteora, offering SPACEX, OPENAI, ANTHRP, ANDURL and others. — [Coinpedia H1 2026 report](https://coinpedia.org/research-report/tokenized-pre-ipo-equity-market-h1-2026-research-report/amp/). PreStocks states tokens give economic exposure only, with no voting, dividend, information or ownership rights. — [Sacra](https://sacra.com/chat/h/8ac8b691-f29c-4a5b-94c1-d383dd24f72e/)
- LI.FI's Solana index lists 32 PreStocks tokens, including ANTHRP (`Pren1FvFX6J3E4kXhJuCiAD5aDmGEb7qJRncwA8Lkhw`), SPACEX, OPENAI, ANDURL, NEURALINK, KALSHI, POLYMARKET, FIGUREAI; some symbols appear twice with different mints. — [LI.FI tokens API](https://li.quest/v1/tokens?chains=1151111081099710)
- Live test, Jupiter Ultra, $25 / $500 (AMM-routed): OPENAI -1.10% / -1.17%; SPACEX -1.93% / -1.99%; ANTHRP -2.40% / -2.26%; ANDURL -2.39% / -2.39%; NEURALINK -2.58% / -2.62%; KALSHI -2.57% / -2.71%; POLYMARKET -2.47% / -2.66%; FIGUREAI -2.57% / -2.67%. The duplicate OPENAI, SPACEX and ANDURL mints returned zero output or no quote. — [Jupiter Ultra order API, 22 Nov 2026](https://lite-api.jup.ag/ultra/v1/order)
- Relay, Base USDC to ANTHRP on Solana in one origin signature: -2.28% at $25, -1.22% at $500. — [Relay quote API, 22 Nov 2026](https://api.relay.link/quote)
- Jupiter lists Tessera as a pre-IPO issuer; Tessera's own platform is not available in some jurisdictions including the US. — [Jupiter docs](https://docs.jup.ag/user-docs/trade/spot/tokenized-stocks.md). CoinGecko shows Tessera SpaceX and OpenAI tokens with market caps around $0.6m each (snapshot date unclear). — [CoinGecko pre-IPO category](https://www.coingecko.com/en/categories/tokenized-pre-ipo-stocks)
- Republic Mirror Tokens "provide economic exposure to major private-market names like SpaceX, Databricks, and ByteDance" through regulated notes. — [Republic](https://republic.com/mirror). The rSpaceX token is a loan note issued by RepublicX, not SpaceX equity. — [Silicon UK press release](https://www.silicon.co.uk/press-release/republic-launches-spacex-linked-token-open-to-all)
- Jarsy offers 1:1 economic-rights tokens from $10 via Delaware LLCs. — [Coinpedia](https://coinpedia.org/research-report/tokenized-pre-ipo-equity-market-h1-2026-research-report/amp/)
- Risk flagged by industry reports: issuer "void" risk and SPV nesting; one report says OpenAI and Anthropic voiding SPV transfers "exposed the fragility of unbacked or unauthorized structures" (single vendor claim). — [CoinMarketCap pre-IPO report, June 2026](https://coinmarketcap.com/events/cmc-pre-ipo-report/), [Coinpedia](https://coinpedia.org/research-report/tokenized-pre-ipo-equity-market-h1-2026-research-report/amp/)
- Robinhood: OpenAI said Robinhood's 2025 "OpenAI tokens" were not OpenAI equity; Tenev said the tokens "aren't technically equity". — [The Block](https://theblock.co/news/business/2026-07-01-robinhood-chain-goes-live-mainnet-alongside-24-7-tokenized-stocks-lighter-perps-planned-crypto-agentic-trading-406918). Robinhood Chain today has an SPCX "SpaceX" token with a $1.91m Uniswap pool. — [DexScreener](https://api.dexscreener.com/tokens/v1/robinhood/0x4a0E65A3EcceC6dBe60AE065F2e7bb85Fae35eEa)
- The xStocks catalog lists "SpaceX xStock" (underlying SPCX), "Anthropic xStock" (underlying ANT) and "Cerebras Systems xStock" (CBRS), each with the underlying on Nasdaq (XNAS) and 24/5 trading mode; there is no OpenAI xStock. — [xStocks public assets API](https://api.xstocks.fi/api/v2/public/assets?page=0)
- Coinbase's list includes ANTc ("Anthropic, PBC") and SPCXc ("Space Exploration Technologies Corp."), both with non-zero supply. — [Coinbase tokenized stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Backpack's Solana tokens include ANT, SPCX and CBRS; ST0x has wtSPCX on Base. — [LI.FI tokens API](https://li.quest/v1/tokens?chains=8453,1151111081099710)
- A June 2026 headline attributes tokenized-equity growth to "SpaceX IPO access". — [The Block](https://www.theblock.co/amp/post/404034/tokenized-equities-5-5-billion-market-cap-fueled-spacex-ipo-exchange-expansion)

### Inferences
- For OpenAI, PreStocks OPENAI (about 1.1%) is the only liquid on-chain exposure found; it is SPV economic exposure, not shares, and carries the void risk above.
- For Anthropic and SpaceX the cleaner equivalents are now the ordinary listed-stock tokens (ANTc/SPCXc on Base, ANTx/SPCXx, Backpack ANT/SPCX, Robinhood SPCX) rather than pre-IPO SPV tokens, since issuers' catalogs treat both as Nasdaq-listed.

### Gaps
- I did not open a primary news source confirming Anthropic's listing; the statement rests on issuer catalog metadata (xStocks, Coinbase).
- Liquidity for ANTx and Backpack ANT was not quoted.
- Tessera, Republic and Jarsy on-chain liquidity and transfer restrictions were not tested; Republic and Jarsy tokens did not appear in the Solana token index under those names.

## 5. Cross-chain execution from Base USDC: which aggregators can do "pay on Base, receive token X on chain Y"

### Takeaway
Relay and LI.FI both do single-signature Base USDC to destination token, but only where an AMM or their own solver has a route: Relay reaches Solana AMM tokens (Backpack, xStocks, PreStocks) and BNB Chain pools; LI.FI additionally reaches Robinhood Chain stock tokens. None of the three bridges tested can reach Ondo's Solana RFQ liquidity, which is the best-priced source, so that route needs a second, Solana-side signature.

### Cited Findings
- Relay's chain list includes Base (8453), Solana (792703809), BNB Chain (56), Ethereum (1), Arbitrum, Robinhood Chain (4663), HyperEVM (999), Mantle, Ink, Monad, TON and Tron. — [Relay chains API](https://api.relay.link/chains)
- Relay pure bridge cost, Base USDC to Solana USDC: $24.997 in, $24.968 out at $25 (-0.12%, relayer fee $0.028); $499.94 in, $499.74 out at $500 (-0.04%, relayer fee $0.17); about 1 second estimated. — [Relay quote API, 22 Nov 2026](https://api.relay.link/quote)
- Relay same-chain and cross-chain swap fees observed: relayer fee about $0.04 on a $25 Base swap and $0.75 on $500; about $0.13-$0.27 at $25 for BNB Chain or Ethereum destinations, about $1.84 at $500 to BNB Chain. — [Relay quote API, 22 Nov 2026](https://api.relay.link/quote)
- Relay successes in one origin signature: Backpack NKE/PFE and xStocks KOx/XOMx on Solana (0.6-1.44%), PreStocks ANTHRP (1.2-2.3%), DISon on BNB Chain (0.77%), wtNVDA on Base (0.10-0.35%). Relay failures: every Ondo Solana token (`NO_SWAP_ROUTES_FOUND`), Robinhood Chain stock tokens (`UNSUPPORTED_CURRENCY`), xStocks on six EVM chains (no routes). — [Relay quote API, 22 Nov 2026](https://api.relay.link/quote)
- Relay's token search finds Ondo tokens only on EVM (e.g. NVDAon on BNB Chain and Ethereum) and returns nothing for ADBEon, JPMon or JPMx by symbol; quotes by address still work where a route exists. — [Relay currencies API](https://api.relay.link/currencies/v2)
- LI.FI indexes, per chain: about 1,440-1,510 xStocks each on Ethereum, BNB Chain, Solana, Optimism, Monad, HyperEVM, Mantle, Ink and Arbitrum; about 485 Ondo tokens each on Ethereum, BNB Chain and Solana; 329 tokens on Robinhood Chain; 40 ST0x tokens and about 68 tokens with Coinbase-style "c" symbols on Base. — [LI.FI tokens API](https://li.quest/v1/tokens?chains=1,56,8453,42161,4663,999,5000,57073,10,143,1151111081099710)
- LI.FI single-quote routes observed: Base USDC to Robinhood Chain stock tokens via `lifiIntents` (about 4 s); to DISon on BNB Chain via `mayan` ($25.11 in, $24.86 out) and via `near` at $500 ($502.11 in, $497.92 out); to wtNVDA on Base via `fly` and `paraswap`. LI.FI's own fee line was about $0.06 at $25 and $1.26-$1.59 at $500 for swaps, and $0.27 / $1.47 for the Robinhood Chain intent route. — [LI.FI quote API, 22 Nov 2026](https://li.quest/v1/quote)
- LI.FI's keyless tier is limited: after roughly 70 quote calls in under 10 minutes it returned "Rate limit exceeded, retry in 2 hours" (code 1005). — [LI.FI quote API, 22 Nov 2026](https://li.quest/v1/quote)
- LI.FI's filtered-route messages show which underlying bridges it considered for these paths: mayan, mayanFastMCTP, near, relaydepository, across, allbridge, symbiosis and glacis; several were rejected because the destination swap had 44-97% price impact or because the bridge "requires a signature" or "does not send ETH to contracts". — [LI.FI quote API, 22 Nov 2026](https://li.quest/v1/quote)
- deBridge DLN: charges a flat `fixFee` of 0.001 ETH on Base-origin orders plus protocol fee, taker margin and operating expenses; Base USDC to JPMx on Solana returned about $23.75 for $25 and $469.20 for $500; Ondo on Solana "is not tradable"; JPMon on BNB Chain returned about $12.32 for $25. — [deBridge DLN quote API, 22 Nov 2026](https://dln.debridge.finance/v1.0/dln/order/quote)
- Jupiter Ultra flow for the Solana leg: `/order` returns a quote and transaction, the user signs, `/execute` broadcasts; JupiterZ swaps are gasless (market maker pays), and Jupiter can cover fees and rent when the user lacks SOL. — [Jupiter developer docs](https://developers.jup.ag/docs/ultra)

Exact technical routes (for the report writer to hand to engineering):
- Route A, Ondo on Solana (two signatures): (1) `POST https://api.relay.link/quote` with `originChainId: 8453`, `destinationChainId: 792703809`, origin USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, destination USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`, `recipient` = user's Solana address; user signs on Base. (2) `GET https://lite-api.jup.ag/ultra/v1/order?inputMint=<USDC>&outputMint=<XXXon mint>&amount=<units>&taker=<user Solana address>`, user signs the returned transaction with the Solana key, then `POST /ultra/v1/execute`. — [Relay quote API](https://api.relay.link/quote), [Jupiter Ultra docs](https://developers.jup.ag/docs/ultra)
- Route B, Backpack / liquid xStocks / PreStocks on Solana (one signature): same Relay call with `destinationCurrency` = the token mint (e.g. Backpack NKE `NKEda5nHhNGgjrE9nDdMvaEmkmJ96qqxzBVZEcKmjSg`, PFE `PFER6ENqP8r8NF3CqVt4mFowxsin3V5MLidBNQFCC3x`). — [Relay quote API](https://api.relay.link/quote)
- Route C, Robinhood Chain (one quote): `GET https://li.quest/v1/quote?fromChain=8453&toChain=4663&fromToken=<Base USDC>&toToken=<stock token address>&fromAmount=...&fromAddress=...&toAddress=...`. — [LI.FI quote API](https://li.quest/v1/quote)
- Route D, same-chain Base (ST0x): Relay or LI.FI quote with both chains 8453. — [Relay quote API](https://api.relay.link/quote)

### Inferences
- Bridge cost is negligible in every route (4-12 bps via Relay); the destination liquidity is the entire cost story.
- deBridge is uncompetitive at $25 because of the flat 0.001 ETH fee, and its routing saw the same thin AMMs.
- LI.FI in production needs an API key (the keyless limit is too low for an app), which is free-tier sign-up rather than KYB, but it is a dependency to plan for.
- Route A requires each user to control a Solana signing key. If Stokd users only have a receive-only Solana address, Route A is not possible without adding a Solana signer (for example an embedded wallet), or without Stokd operating its own Solana wallet as an intermediary, which would change Stokd's role from router to counterparty.

### Gaps
- Across, Squid, Mayan (direct), and Jumper were not queried directly; Mayan and Across appeared only as LI.FI sub-routes.
- Whether Relay can be configured to use Jupiter's RFQ leg on Solana (which would make Ondo single-signature) is unknown; the public quote endpoint did not.
- Whether LI.FI's intent route to Robinhood Chain needs one or two user signatures on Base (approval plus deposit) was not inspected in the transaction data.
- Token-2022 handling on the destination (associated token account creation for the recipient) was not verified for Ondo or xStocks deliveries through these bridges.

## 6. Bottom line: coverage ranking and best executable source for 20 sample tickers

### Takeaway
Ranked by missing tickers realistically fillable under 3% all-in from Base USDC: (1) Ondo on Solana via Jupiter RFQ, about 106 of the 325 never-minted Coinbase tickers at under 1%, two signatures, 24/5 only; (2) Backpack on Solana via Relay, 22 tickers at about 0.6-1.2%, one signature, 24/7; (3) Robinhood Chain via LI.FI, up to about 31 tickers but only those with deep pools qualify; (4) xStocks, 204 tickers on paper but only a handful executable under 3% on the test day; (5) ST0x on Base, 3 tickers. For all 20 sample tickers the best quote was the Ondo token on Solana.

### Cited Findings
- Coinbase's API lists 415 tokens; 325 have `total_supply` of zero and 90 have been minted. The user's figure of 367 without a DEX pool is a different cut (pool existence) that I did not recompute. — [Coinbase tokenized stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Ticker coverage of the 325 zero-supply set: xStocks 204 (ISIN match); Ondo 106 (Solana index) to 112 (Ethereum index); Robinhood Chain 31 (symbol match); Backpack 22; ST0x 3. Union of Ondo, xStocks and Backpack: 223 of 325 (303 of all 415). 102 zero-supply tickers have neither an Ondo nor an xStocks token (examples: HON, KSS, JBLU, UPST, TDOC, YELP, SHAK, PZZA, BYND, CHPT, FUBO, TRIP, UAA). — computed from [Coinbase API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500), [xStocks API](https://api.xstocks.fi/api/v2/public/assets?page=0), [LI.FI tokens API](https://li.quest/v1/tokens?chains=1,56,8453,4663,1151111081099710)
- Of the 20 sample tickers, Coinbase has already minted BAC, KO, PFE, PYPL and UNH (non-zero supply); the other 15 have zero supply. — [Coinbase tokenized stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)

Sample table. Figures are quote vs reference price for $25 / $500 on Sunday 22 Nov 2026. "Ondo Sol" = Jupiter Ultra JupiterZ RFQ (add about 0.04-0.12% for the Relay bridge leg; needs a Solana signature). "xStock Sol" and "Backpack Sol" = Jupiter Ultra AMM quote; where a Relay one-signature quote was taken it is shown as "Relay". Sources for every cell: [Jupiter Ultra order API](https://lite-api.jup.ag/ultra/v1/order), [Relay quote API](https://api.relay.link/quote), [LI.FI quote API](https://li.quest/v1/quote), [DexScreener](https://api.dexscreener.com/tokens/v1/robinhood/0x4EA005168D7F09a7A0Ba9D1DEf21a479950E44C2), all 22 Nov 2026.

| Ticker | Best executable today | Ondo Sol (RFQ) | xStock Sol (AMM) | Other |
|---|---|---|---|---|
| ADBE | ADBEon, Solana | -0.46% / -0.46% | -51% / -76% | Relay to ADBEon BNB: -4.0% / rejected |
| JPM | JPMon, Solana | -0.10% / -0.10% | -2.0% / -5.5% | Relay to JPMon BNB: -16.5% / rejected |
| CRWD | CRWDon, Solana | -0.33% / -0.33% | -0.8% / -52% | Robinhood CRWD: no pool found |
| COST | COSTon, Solana | -0.09% / -0.09% | no quote | Backpack COST -1.07% / -1.19%; Robinhood COST pool $164k (not quoted) |
| BAC | BACon, Solana | -0.12% / -0.12% | -20% / -30% | Coinbase BACc has supply |
| DIS | DISon, Solana | -0.25% / -0.25% | no quote | Relay to DISon BNB (one signature): -0.77% / -0.78% |
| V | Von, Solana | -0.09% / -0.08% | -7.0% / -15% | none |
| MA | MAon, Solana | -0.21% / -0.21% | -3.5% / -5.2% | none |
| UNH | UNHon, Solana | -0.18% / -0.18% | +0.4% / -1.0% | Coinbase UNHc has supply |
| NKE | NKEon, Solana | -0.05% / -0.05% | no quote | Backpack NKE -0.17% / -0.35%; Relay one-signature -1.00% / -0.60% |
| PFE | PFEon, Solana | -0.10% / -0.10% | -7.7% / -33% | Backpack PFE -0.32% / -0.58%; Relay -1.05% / -0.73%; Robinhood PFE via LI.FI $24.61 / $493.29 out; Coinbase PFEc has supply |
| T | Ton, Solana | -0.27% / -0.27% | no quote | none |
| UBER | UBERon, Solana | -0.42% / -0.42% | -6.8% / -31% | none |
| SHOP | SHOPon, Solana | -0.42% / -0.42% | no quote | Backpack SHOP -0.13% / -0.40%; Robinhood SHOP pool $8.7k |
| SNOW | SNOWon, Solana | -0.24% / -0.24% | -99.99% | none |
| PYPL | PYPLon, Solana | -0.25% / -0.25% | -67% / -95% | Coinbase PYPLc has supply |
| CSCO | CSCOon, Solana | -0.23% / -0.23% | -5.0% / -91% | none |
| WMT | WMTon, Solana | -0.18% / -0.18% | -0.95% / -4.9% | none |
| KO | KOon, Solana (or KOx one-signature) | -0.05% / -0.05% | +0.27% / +0.03% | Relay to KOx: -1.01% / -0.67%; Coinbase KOc has supply |
| XOM | XOMon, Solana (or XOMx one-signature) | -0.26% / -0.26% | -0.34% / -1.15% | Relay to XOMx: -0.79% / -1.44%; Robinhood XOM pool $752 |

Notes on the table: PYPLon, CSCOon and Von each returned the "outside of market hours" error on one of two attempts and a quote on the other; JPMon quoted in the batch run and errored minutes later. — [Jupiter Ultra order API, 22 Nov 2026](https://lite-api.jup.ag/ultra/v1/order)

### Inferences
- A one-signature-only design (no Solana signer) can fill, under 3%, only: KO, XOM, UNH and small WMT buys (xStocks via Relay), NKE, PFE, SHOP, COST (Backpack via Relay), DIS (Ondo on BNB Chain via Relay), and possibly COST/PFE on Robinhood Chain via LI.FI. That is 8-9 of 20, versus 20 of 20 with the two-signature Ondo route.
- A sensible routing order for the app: Coinbase token on Base if it has a pool; else Ondo on Solana via Jupiter RFQ during the 24/5 window; else Backpack on Solana via Relay (24/7); else an xStock or Robinhood/ST0x token only if a live quote is inside the 3% limit; else show "no market".
- Because every route here is a live quote, the app can enforce the 3% ceiling itself by comparing each quote to a reference price (Chainlink or the issuer's indicative price) and refusing anything outside it; this also protects against mispriced thin pools like the Robinhood SHOP pool.
- Legal eligibility is the same shape for all of these issuers: none is offered to US persons, Ondo additionally excludes Canada and others, Robinhood restricts Canada, the UK and Switzerland, and secondary buyers generally cannot redeem without issuer KYC. Stokd would be routing users to secondary markets, not onboarding them with the issuer; integrators are expected to apply the jurisdiction restrictions themselves. This is a factual summary, not legal advice.

### Gaps
- No weekday data. The ranking between xStocks and Ondo could narrow during 24/5 hours if xChange RFQ liquidity shows up in aggregator quotes; it could also widen if weekend Ondo quotes turn out not to be executable.
- Coverage counts are ticker or ISIN matches against issuer catalogs, not proof of executable liquidity for each ticker; only the 20 sample tickers (plus a few megacaps) were actually quoted.
- The user's exact list of 367 "no pool" tickers was not available to me; coverage was computed against Coinbase's 325 zero-supply tickers instead.
- Sell-side (token back to USDC) quotes were not collected for any route; exit liquidity on weekends for Ondo tokens is a specific risk because the one sell quote attempted returned the market-hours error.
