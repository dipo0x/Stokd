# Free real data sources for price, chart, live trades and inflow/outflow across the Coinbase Tokenized Stocks on Base

Research date: Sunday 22 November 2026. All live tests ran between 22:38 and 22:55 UTC, with the US market closed (weekend). No API keys or sign-ups were used. "Live test" below means a keyless request made from the research machine at that time; the URL given is the exact endpoint called.

Headline facts that change the plan:

- The Coinbase list now has **415** tokens, not 414. Only **90** have ever been minted; **325 have zero supply**, so no on-chain flow, trade or holder data can exist for them.
- **Pyth is no longer free.** Hermes returns `401 unauthorized` for every price endpoint without a paid key, and US equities sit in a $5,000/month bundle.
- The only keyless source found that covers **415 of 415** tickers for price, daily change and charts is Nasdaq's public website JSON API. It is undocumented, flaky, and Nasdaq's site terms are personal, non-commercial.
- Coinbase `nav_price` is exactly the Chainlink feed value, and exists for **13** tokens only.

## 1. Pyth Network equity feeds: coverage, keyless access, on-chain cost, history, licence

### Takeaway
Pyth lists 1,053 regular-hours US equity feeds covering 253 of the 415 tokens (61%), but since the Pyth Core upgrade on 26 August 2026 every Hermes price endpoint needs a paid API key, so Pyth cannot be Stokd's free price source. On-chain Pyth equity prices on Base are months stale because nobody pushes them.

### Cited Findings
- The feed catalogue is still keyless. `GET https://hermes.pyth.network/v2/price_feeds?asset_type=equity` returned HTTP 200 with 1,279 equity feeds (live test). — [Hermes feed list](https://hermes.pyth.network/v2/price_feeds?asset_type=equity)
- Breakdown of those 1,279 feeds by symbol prefix: `Equity.US.<T>/USD` 1,053; `Equity.HK` 107; `Equity.Index.*` 45; `Equity.JP` 22; `Equity.CN` 19; `Equity.KR` 18; `Equity.TW` 10; `Equity.IN` 1; three `Equity.US.VX*` futures-style symbols; one `Pyth.HL.SPCX/USDC` (live test, counted locally). — [Hermes feed list](https://hermes.pyth.network/v2/price_feeds?asset_type=equity)
- There are **no pre-market, post-market or overnight variants** in the list today: zero symbols carry a `.PRE`, `.POST` or `.ON` suffix, and all 1,053 US feeds carry the schedule `America/New_York;0930-1600` Monday to Friday (live test). — [Hermes feed list](https://hermes.pyth.network/v2/price_feeds?asset_type=equity)
- Each feed object carries `id`, `market_hours {is_open, next_open, next_close}` and `attributes {symbol, description, display_symbol, nasdaq_symbol, quote_currency, schedule, min_channel}`. `min_channel` is `fixed_rate@200ms` for 1,019 feeds, `fixed_rate@50ms` for 255 and `real_time` for 5 (live test). — [Hermes feed list](https://hermes.pyth.network/v2/price_feeds?asset_type=equity)
- Coverage against the Coinbase list (ticker = token symbol minus the trailing `c`): 252 of 415 match `Equity.US.<ticker>/USD` directly, plus BRK.B, which Pyth names `Equity.US.BRK-B/USD` (its `nasdaq_symbol` attribute is `BRK.B`). Total **253 of 415**. Of the 90 minted tokens, 78 are covered (live test, both lists joined locally). — [Hermes feed list](https://hermes.pyth.network/v2/price_feeds?asset_type=equity); [Coinbase list](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Minted tokens with no Pyth feed (12): SAN, HTZ, SE, UL, PTON, DUOL, BUD, NVAX, WRD, CAKE, HSAI, INFY. — [Hermes feed list](https://hermes.pyth.network/v2/price_feeds?asset_type=equity)
- All 162 listed tickers with no Pyth US equity feed: SAN HTZ SE UL PTON DUOL BUD NVAX WRD CAKE HSAI INFY RKT FUN LYFT DOCN COHU MIR TRON SEZL QXO NUVB ABSI XXI PLNT ALNT SMPL OMER ANF IONS SERV CAVA MVIS CHPT BROS TNDM HOG SOC RR REAL CGNX GT WING OPNW SIDU ASST TRIP OPAD VC WU WAY PRME CRMD TGTX NRGV UMAC HRB YOU BOOT FIGS UI SWBI QUIT CROX GRPN ANNX SYM TKR ROOT BLNK VOYG VPG NTLA GAME CADL SNDX SHAK DNUT NN AEO YETI WHR YELP JBLU PZZA IBRX PCT AMPX NEXT GSAT EAT RH LCID BZFD UAA PLAY WW W FOUR S MDGL U SRPT ACI RIGL OLLI NKTR DAVE GEMI PS COMP TDOC CHWY KODK KRMN KD VSXY TMDX SPHR EVER RUN OWL JACK AAP SG WOOF RBRK LWLG ETSY GAP ENVX SANA BKSY ACMR IRON LOVE WGS MED DNA CRVS HE WTI BEAM LFMD SM SLDP WKHS PUMP CC SAM SPB FIZZ MTN VERA VRDN CAN BW LEU HYMC OPRA VVV FUBO. — [Hermes feed list](https://hermes.pyth.network/v2/price_feeds?asset_type=equity)
- The ten requested tickers all have a feed. Feed ids: ADBE `df82dc88ea742bb42bdb845e5fc3ca4eef2354c67357d338221e8a696891b4ca`; JPM `7f4f157e57bfcccd934c566df536f34933e74338fe241a5425ce561acdab164e`; CRWD `baed936d3c6c2e34104e92c6b015b97ce96adc5ab4f04230c1270e1162e7a270`; COST `163f6a6406d65305e8e27965b9081ac79b0cf9529f0fcdc14fe37e65e3b6b5cb`; BAC `21debc1718a4b76ff74dadf801c261d76c46afaafb74d9645b65e00b80f5ee3e`; DIS `703e36203020ae6761e6298975764e266fb869210db9b35dd4e4225fa68217d0`; BRK.B (as `BRK-B`) `e21c688b7fc65b4606a50f3635f466f6986db129bf16979875d160f9c508e8c7`; ORCL `e47ff732eaeb6b4163902bdee61572659ddf326511917b1423bae93fcdf3153c`; UBER `c04665f62a0eabf427a834bb5da5f27773ef7422e462d40c7468ef3e4d39d8f1`; SNOW `14291d2651ecf1f9105729bdc59553c1ce73fb3d6c931dd98a9d2adddc37e00f` (live test). — [Hermes feed list](https://hermes.pyth.network/v2/price_feeds?asset_type=equity)
- **Prices could not be fetched for any of the ten.** `GET https://hermes.pyth.network/v2/updates/price/latest?ids[]=<id>&parsed=true` returned `HTTP 401` with body `unauthorized`. The same happened for a crypto feed (BTC/USD), for the SSE endpoint `/v2/updates/price/stream`, for the legacy `/api/latest_price_feeds`, and on `hermes-beta.pyth.network` (live test). — [Hermes latest price endpoint](https://hermes.pyth.network/v2/updates/price/latest)
- Pyth's docs confirm the change: Pyth Core was upgraded on 26 August 2026 at 16:00 UTC; "Hermes now requires a Pyth API Key"; the key goes in `Authorization: Bearer $PYTH_API_KEY`; `hermes.pyth.network` and `pyth.dourolabs.app/hermes` serve the same API with unchanged routes; keys come from Pyth Terminal, where "a free trial is included, paid plans cover ongoing use". — [Pyth Core Upgrade docs](https://docs.pyth.network/price-feeds/core/upgrade/preparing)
- Pyth's own announcement says "API keys and production integrations require a paid plan" and that free Terminal access is only for "viewing and exploring data" inside the app. — [Pyth: API access is changing](https://pyth.substack.com/p/api-access-is-changing)
- Published prices per month: Starter $500 (crypto, NAV, redemption rates, crypto indices; no equities); US Equities bundle $5,000; All Asset Classes $10,000. — [Pyth blog: The Pyth Core Upgrade](https://www.pyth.network/blog/the-pyth-core-upgrade)
- The same blog gives the cutover date as 31 July, while the docs say the upgrade completed on 26 August 2026. The two official sources conflict on the date; the live 401 confirms the requirement is in force either way. — [Pyth blog](https://www.pyth.network/blog/the-pyth-core-upgrade); [Pyth docs](https://docs.pyth.network/price-feeds/core/upgrade/preparing)
- Pyth Pro has no hard technical rate limit; limits (WebSocket connections, feeds, channels) are set by the service agreement. — [Pyth rate limits](https://docs.pyth.network/price-feeds/core/rate-limits)
- History is gone for keyless users. `GET https://benchmarks.pyth.network/v1/shims/tradingview/history?symbol=Equity.US.ADBE/USD&resolution=60&from=..&to=..` returned HTTP 404 with an empty body, as did `/v1/shims/tradingview/config` and `/symbols`. `GET https://benchmarks.pyth.network/v1/updates/price/<ts>?ids=<id>` returned `401 unauthorized` (live test). — [Pyth Benchmarks TradingView shim](https://benchmarks.pyth.network/v1/shims/tradingview/history)
- Pyth contract addresses on Base mainnet: Pyth Core `0x8250f4aF4B972684F7b336503E2D6dFeDeB1487a`; Pyth Core Compatible `0xbC16aee60f64864882BC6C4E428e148Fc0E272F5`; Pyth Pro `0xACeA761c27A909d4D3895128EBe6370FDE2dF481`. — [Pyth EVM contract addresses](https://docs.pyth.network/price-feeds/core/contract-addresses/evm)
- The original Pyth Core contract was upgraded in place, so its address did not change. — [Pyth Core Upgrade docs](https://docs.pyth.network/price-feeds/core/upgrade/preparing)
- On-chain equity prices on Base are stale. `getPriceUnsafe(bytes32)` (selector `0x96834ad3`) on `0x8250…487a` returned AAPL 308.56 with publish time 2026-07-02T20:00:00Z and ADBE 372.72 with publish time 2025-07-24T15:41:19Z. ETH/USD on the same contract was published 2026-11-22T18:23:49Z (live test via `eth_call`). — [Base public RPC](https://mainnet.base.org)

### Inferences
- Pyth is ruled out for Stokd on cost: equities need the $5,000/month bundle and the Starter plan excludes them. The "free trial" has no published length or limits and would need a sign-up.
- Making a Pyth price verifiable on Base needs a signed update from Hermes, which itself needs the paid key, so the pull-oracle route is not available for free either.
- Reading Pyth's Base contract is free but useless for equities: nobody is pushing them (AAPL last pushed in July 2026).
- Even with a key, Pyth would leave 162 tickers (39%) without a price, mostly small caps and ADRs.
- The feed catalogue remains a free way to learn regular-hours schedules and holiday calendars (the `schedule` and `market_hours` fields), which is useful for a "market closed" label.

### Gaps
- The on-chain update fee on Base was not measured. `getUpdateFee` needs a real signed update payload, which needs a key. The Pyth "On-chain Fees" page was not fetched.
- Pyth's data licence and display terms for paid plans were not read; they are moot without a plan.
- Length and limits of the Pyth Terminal free trial are not published on the pages read.
- It is unclear why the list has no extended-hours variants. Pyth may have folded sessions into the single feed or moved them elsewhere; no source found.

## 2. Chainlink on Base: Coinbase ticker feeds, 24/7 feeds, Data Streams

### Takeaway
Base has 14 "Coinbase <ticker>" 24/5 feeds and 3 "(24/7)" feeds, readable for free by anyone with an RPC call, but they cover only 13 of the 415 tokens. Data Streams equity streams need a paid subscription, and the 24/7 streams are early access only.

### Cited Findings
- The Base directory lists 197 feeds. 14 are named "Coinbase <ticker>" with `marketHours: us_equities_24/5`: AAPL, AMZN, ANT, COIN, CRCL, GOOGL, INTC, META, MSFT, MSTR, NVDA, SNDK, SPCX, TSLA. 3 are named "(24/7)" with `feedType: 247Price`: GOOGL, NVDA, TSLA (live test, counted locally). — [Chainlink reference data directory, Base](https://reference-data-directory.vercel.app/feeds-ethereum-mainnet-base-1.json)
- Proxy addresses from that directory. 24/5: AAPL `0x787f13dEa48Db0897CbCDD985de77809D837F988`; AMZN `0x06A8E4b3aBB3B7543d8396FB2B763d22820cB295`; ANT `0xeEDc7412E991a3F2BD693eb2aC7fB0F27d4660dA`; COIN `0x408e44f504A7371a345F03a73dDC96A4b48e8aa7`; CRCL `0x0231cF2635D1E17bB5c2462cc7504Ba1fBd61f33`; GOOGL `0x5bF49E0ffA937CE2FfF033c739aD7C634c4D34F2`; INTC `0xAB657C39bac0D5886250D70849e2E3E008F2EECB`; META `0x6526aE6797A76123638b863AeE4dD27Ba4E4b27D`; MSFT `0xeB10A6c9aa7E537aEd766C08c35Dae35B321b18c`; MSTR `0xB3cE282CD188b35DA0E38D8Bc7d58e33173D202a`; NVDA `0x04689a41629776563E6822F76f2e57D148d28513`; SNDK `0x388b0dC46C0Fb05A74BeE0994fa5b02c6Fcca2eA`; SPCX `0x6A634B235903C4ad6376892180d6fF8612e3Fa68`; TSLA `0xFaf869185383a24F8cb00e27BdA6b63B9905DCb4`. 24/7: GOOGL `0xdD9b9EC942477AA672a15adF91AC5089BD86cD85`; NVDA `0x48D9731AF6cc55b879FE76a4Bd1A6c2C0bDaf944`; TSLA `0xa5Ccd0315346b9A8A1D0AFEcD7Cc4e820e405e96`. All show heartbeat 86,400 s, deviation 0.5%, 8 decimals. — [Chainlink reference data directory, Base](https://reference-data-directory.vercel.app/feeds-ethereum-mainnet-base-1.json)
- 13 of the 14 feeds map to a listed token; there is no `COINc` in the Coinbase list. The 13 are exactly the 13 tokens that carry `nav_price` in the Coinbase API (live test, joined locally). — [Chainlink directory](https://reference-data-directory.vercel.app/feeds-ethereum-mainnet-base-1.json); [Coinbase list](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Base's own docs list only 10 feeds (no ANT, COIN, CRCL or INTC), so the directory is ahead of the docs. — [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)
- What a 24/5 feed reports: "Token Price = Underlying Equity Market Price × Multiplier", the "Total Return Value" of the token. The underlying price comes from Chainlink's 24/5 equity feeds across regular, pre-market, post-market and overnight sessions. The multiplier is read from Coinbase's on-chain oracle registry. — [Chainlink: Base Tokenized Equities (Coinbase B20)](https://docs.chain.link/data-feeds/tokenized-equity-feeds/coinbase)
- The underlying price is "not from onchain or DEX trading of the token; the token's DEX price does not feed the oracle". — [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)
- Update rule: during market hours the feed updates on a 0.5% deviation or at least every 24 hours. Off-hours (nights, weekends, holidays, corporate-action pauses) "it stops updating and holds the last value, so `updatedAt` stops advancing". — [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)
- Weekend window for 24/5 feeds is Friday 20:00 to Sunday 20:00 ET; the feed "will report the last onchain value published before the market closed" and "may not match the official exchange closing price". — [Chainlink: Tokenized Equity Feeds](https://docs.chain.link/data-feeds/tokenized-equity-feeds)
- Chainlink warns that in overnight and extended sessions a feed may surface "a reported price of zero" or other values "not economically meaningful", with fresh timestamps. — [Chainlink: Tokenized Equity Feeds](https://docs.chain.link/data-feeds/tokenized-equity-feeds)
- "Issuer-specific risk is not priced into these feeds": insolvency, custody failure or a redemption halt do not change the answer. — [Chainlink: Base Tokenized Equities (Coinbase B20)](https://docs.chain.link/data-feeds/tokenized-equity-feeds/coinbase)
- What a 24/7 feed represents: during the week it behaves like the 24/5 feed; "on weekends and US market holidays, instead of holding the last Friday price, they continue to update from an off-hours price derived from perpetual futures markets". The off-hours value is "a smoothed price that follows a composite of perpetual futures venues", referenced to the Friday close, multiplied by the issuer multiplier. — [Chainlink: 24/7 Smoothed Tokenized Equity Feeds](https://docs.chain.link/data-feeds/tokenized-equity-feeds/24-7)
- The 24/7 off-hours price "is built from perpetual futures, not from spot trading in the underlying shares or from secondary market prices of the tokens themselves". The feeds are "built for lending protocols", and "all developers must contact" Chainlink before integrating. — [Chainlink: 24/7 Smoothed Tokenized Equity Feeds](https://docs.chain.link/data-feeds/tokenized-equity-feeds/24-7)
- Off-hours perpetual futures data "is currently delivered through a single data provider". — [Chainlink: 24/7 US Equities streams](https://docs.chain.link/data-streams/rwa-streams/24-7-us-equities)
- Live readings via `latestRoundData()` (selector `0xfeaf968c`) at 22:44 UTC Sunday: Coinbase NVDA 129.82480034, updated 2026-11-20T23:42:40Z; Coinbase NVDA (24/7) 133.39752014, updated 2026-11-22T21:54:55Z; Coinbase GOOGL 269.71567647, updated 2026-11-20T21:42:19Z; GOOGL (24/7) 274.51190134, updated 2026-11-22T10:23:17Z; Coinbase TSLA 350.45, updated 2026-11-20T22:43:49Z; TSLA (24/7) 358.08989272, updated 2026-11-22T11:15:57Z (live test via `eth_call`). — [Base public RPC](https://mainnet.base.org)
- Data Streams is not free: "Chainlink Data Streams uses a subscription-based billing option"; mainnet pricing is by contacting Chainlink; the pay-per-verification model "has been deprecated". — [Chainlink Data Streams billing](https://docs.chain.link/data-streams/billing)
- The 24/7 US Equities streams are "available to a limited set of integrators" (early access, on request). — [Chainlink: 24/7 US Equities streams](https://docs.chain.link/data-streams/rwa-streams/24-7-us-equities)
- For history, Base's docs suggest querying "Chainlink round history by `roundId`". — [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)

### Inferences
- Stokd's "11 tickers with a Chainlink feed" can grow to 13 today: ANT, CRCL and INTC are in the directory (the count of 11 presumably predates them or excludes some).
- On a weekend the 24/5 and 24/7 feeds disagree by design (NVDA 129.82 against 133.40 on Sunday). If Stokd shows a 24/7 value it must be labelled as a smoothed, perpetual-futures-derived weekend reference, not a stock price.
- Chainlink feeds are the only free, on-chain-verifiable price for these tokens, and they stop at 13 tokens. For the other 402 no oracle exists on Base.
- Reading a feed costs one `eth_call`; 17 feeds fit in one multicall, so RPC limits are not a concern here.

### Gaps
- The table of 24/7 feed addresses on Chainlink's docs page did not render in the text fetched; the three addresses above come from the directory JSON only.
- Chainlink's Terms of Service were not read for display rights. On-chain reads are permissionless in practice; no explicit display licence wording was collected.
- Whether more Coinbase feeds are planned, or on what schedule, is not stated anywhere read.

## 3. Coinbase API: nav_price, supply and other public Coinbase endpoints

### Takeaway
`nav_price` is present for 13 of 415 tokens and is simply the latest Chainlink 24/5 feed value (identical number and timestamp), so it adds no coverage. The same single call does give `total_supply`, `multiplier` and `first_mint_date`, which makes it the cheapest honest input for supply-based flows; no other public Coinbase endpoint prices these tokens.

### Cited Findings
- `GET https://api.coinbase.com/v1/tokenized-stocks?page_size=500` returned HTTP 200, 987,683 bytes, **415 tokens**, no `next_page_token`. Every token has `contract_address` (all start `0xb2000000`), `symbol` (all end in `c`), `name`, `decimals` 8, `isin` (all prefixed `US`), `multiplier` and `description`. 413 have `adgm_isin`, 387 `icon_url` (live test). — [Coinbase Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- `nav_price` and `nav_price_updated_at` are present for **13 tokens**: ANTc 87.595; CRCLc 48.795; TSLAc 350.45; GOOGLc 269.71567647; SNDKc 649.44; MSTRc 79.37; INTCc 52.915; NVDAc 129.82480034; SPCXc 129.34; METAc 567.17792022; MSFTc 489.199; AAPLc 345.29769685; AMZNc 250.879 (live test). — [Coinbase Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Freshness: the 13 timestamps ran from 2026-11-20T21:15:17Z to 2026-11-21T00:56:41Z, that is Friday's post-market session, about 46 to 49 hours before the fetch on Sunday evening (live test). — [Coinbase Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- `nav_price` equals the Chainlink feed exactly. NVDAc `nav_price` 129.82480034 at 2026-11-20T23:42:40Z matches `latestRoundData()` on Coinbase NVDA (129.82480034, same second); GOOGLc and TSLAc match the same way (live test). — [Coinbase Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500); [Base public RPC](https://mainnet.base.org)
- Coinbase's definition: "`nav_price` is the most recently published Chainlink-based NAV/reference value for the token. It is not a live bid/ask or execution price." `nav_price_updated_at` "is when `nav_price` was last updated onchain"; feeds "hold their last value outside market hours". "Do not treat missing NAV data as a usable price." — [Base: Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)
- `total_supply` and `first_mint_date` are present for **90 tokens** only. The docs say zero-valued fields are omitted and that `first_mint_date` "can be absent if the token has never been minted". `total_supply` "is a token-unit amount, not the number of underlying shares" (live test plus docs). — [Coinbase Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500); [Base: Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)
- Zero supply was confirmed two ways for the suggested test token ADBEc `0xb20000000000000000000034533ed3961f222cd4`: `totalSupply()` on-chain returned 0, and `GET https://api.coinbase.com/v1/tokenized-stocks/total-supply/0xb200…2cd4` returned `0`. NVDAc `0xb20000000000000000000078ee7ce2fE4908108C` returned 62019.73777574 from both (live test). — [Coinbase total-supply endpoint](https://api.coinbase.com/v1/tokenized-stocks/total-supply/0xb20000000000000000000078ee7ce2fE4908108C); [Base public RPC](https://mainnet.base.org)
- First mints: earliest 2026-08-12 (NVDAc, METAc, AAPLc, GOOGLc); by month August 4, September 34, October 33, November 19; latest ANTc on 2026-11-19 (live test). — [Coinbase Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- `multiplier` is exactly 1 for 403 tokens and differs for 12. Examples: SNDKc 8; GOOGLc 1.0003771186767842; NVDAc 1.0005379395763694; AAPLc 1.0005003893019802; one token at 1.558821201905387 (live test). — [Coinbase Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- "One B20 token does not permanently equal one share. Always apply the current multiplier." Cash dividends are converted to shares and shown as a multiplier increase; splits change the multiplier; holder balances never change. — [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)
- Worked check of the multiplier: SNDKc `nav_price` 649.44 with multiplier 8 implies an underlying of 81.18; Nasdaq showed SNDK last sale $79.24 on 20 November with previous close $94.395 (live test). — [Coinbase Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500); [Nasdaq quote API, SNDK](https://api.nasdaq.com/api/quote/SNDK/info?assetclass=stocks)
- Documented endpoints under the base URL `https://api.coinbase.com/v1/tokenized-stocks`: `/` (list), `/chains`, `/total-supply/{contract_address}`, `/metadata/{ticker}`, `/images/{symbol}`, `/prospectus/{ticker}`, `/prospectuses`, `/corporate-actions/{id}`. "The API is read-only and does not require an API key." None returns candles, trades or volume. — [Base: Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)
- Pagination: default `page_size` 100, capped at 500; follow `next_page_token` until it is omitted. Errors: 400 invalid input, 404 not found, 503 "data is temporarily unavailable". — [Base: Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)
- `GET /chains` returned chain 8453 with `policy_registry_address 0x8453000000000000000000000000000000000002`, `token_supply_manager_address 0xD1Ca4dAcdf3231011D175351f1f02D15C7c5664C`, `token_factory_address 0x4bA3E29E254F25E94E61C4c9d67b37027331534D` (live test). — [Coinbase chains endpoint](https://api.coinbase.com/v1/tokenized-stocks/chains)
- The on-chain oracle registry that holds multiplier and pause state is `0x3f3E8cf41cdd3b1D118c16471aB0113DfDDd5CaD`. — [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)
- Other Coinbase endpoints carry no tokenized-stock prices: `https://api.coinbase.com/v2/prices/AAPLc-USD/spot` returned 404 "not found"; `https://api.coinbase.com/v2/exchange-rates?currency=AAPLc` returned 400 "base currency not recognized"; `https://api.exchange.coinbase.com/products` returned 847 products with none for AAPL, TSLA, NVDA, ORCL, GOOGL, MSTR or SPCX; the public Advanced Trade list `https://api.coinbase.com/api/v3/brokerage/market/products` returned 917 products, all `SPOT` on venue `CBE`, none equity-related (live test). — [Coinbase Exchange products](https://api.exchange.coinbase.com/products); [Coinbase Advanced Trade public products](https://api.coinbase.com/api/v3/brokerage/market/products)
- The response headers on the list endpoint show `cf-cache-status: DYNAMIC` and no rate-limit headers (live test). — [Coinbase Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=1)
- Coinbase states the tokens "are available only to persons in eligible jurisdictions outside of the United States" and that "presence in the response does not imply trading availability or eligibility". — [Base: Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)

### Inferences
- Roughly 78% of the catalogue (325 of 415) is listed but never issued. For those pages the honest state is "No tokens issued yet", with an underlying-stock reference price at most. No source can supply flows, trades or holders for them because none exist.
- Polling the list endpoint every few minutes and storing `total_supply` per token gives 24-hour and 7-day supply change for all tokens from one keyless call, with no RPC work.
- A token whose `total_supply` appears for the first time is the trigger to add it to the on-chain log-tracking set.
- `nav_price` should be displayed with its own timestamp and the word "reference"; on weekends it is up to two days old by design.

### Gaps
- No rate limit is documented for `api.coinbase.com/v1/tokenized-stocks`; none was hit in about ten calls.
- Coinbase's own asset pages could not be read: `https://www.coinbase.com/price/apple-coinbase-tokenized-stock` returned HTTP 403 to a scripted request, so how Coinbase labels price there is unverified.
- `/metadata/NVDA` returned 404 "ticker NVDA is not a listed tokenized equity token"; the expected ticker format for `/metadata` and `/corporate-actions` was not worked out.

## 4. Free traditional market-data APIs: which can price and chart all tickers, and which gives a live tape

### Takeaway
Nasdaq's public website API is the only keyless source tested that covered all 415 tickers with last sale, daily change, one-minute intraday charts, daily history and after-hours prints, but it is undocumented and its terms are personal, non-commercial. No free source gives a real-time, redistributable trade tape for all 415 stocks: Finnhub (50 symbols) and Alpaca (30 symbols, IEX only) cap their free WebSockets, and the other free tiers are too small, end-of-day, or licensed for internal use only.

### Cited Findings

Nasdaq public JSON API (keyless, undocumented)

- One call returns every US-listed stock: `GET https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=25&offset=0&download=true` returned HTTP 200, 2.29 MB, 7,301 rows with `symbol, name, lastsale, netchange, pctchange, volume, marketCap, country, ipoyear, industry, sector`. All **415 of 415** Coinbase tickers were present with a non-empty `lastsale` (BRK.B appears as `BRK/B`). A browser-style `User-Agent` and `Accept: application/json` were sent (live test). — [Nasdaq screener API](https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=25&offset=0&download=true)
- The screener was **one trading day behind** when tested on Sunday: it showed ADBE $221.68, which the per-symbol endpoint reports as the previous close, against a 20 November last sale of $217.71. It also showed SNDK at $755.16 while the per-symbol endpoint showed $79.24 with previous close $94.395 (live test). — [Nasdaq screener API](https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=25&offset=0&download=true); [Nasdaq quote API, ADBE](https://api.nasdaq.com/api/quote/ADBE/info?assetclass=stocks)
- Per-symbol quote: `GET https://api.nasdaq.com/api/quote/{TICKER}/info?assetclass=stocks` returns `primaryData {lastSalePrice, netChange, percentageChange, lastTradeTimestamp, isRealTime, bidPrice, askPrice, volume}`, `marketStatus`, `exchange`, and 52-week range. Sample: ADBE `"lastSalePrice":"$217.71","netChange":"-3.97","percentageChange":"-1.79%","lastTradeTimestamp":"Nov 20, 2026","isRealTime":false`, `"marketStatus":"Closed"` (live test). — [Nasdaq quote API, ADBE](https://api.nasdaq.com/api/quote/ADBE/info?assetclass=stocks)
- Results for the requested tickers from the per-symbol endpoint (20 November): JPM $310.60 (-3.00%); CRWD $229.44 (-5.76%); COST $1,102.15 (+0.76%); BAC $47.065 (-3.10%); DIS $117.98 (-1.89%); ORCL $101.17 (-8.50%); UBER $63.475 (-3.24%); SNOW $254.79 (-5.14%); ADBE $217.71 (-1.79%). NYSE-listed names work as well as Nasdaq-listed ones (live test). — [Nasdaq quote API, JPM](https://api.nasdaq.com/api/quote/JPM/info?assetclass=stocks)
- Reliability: of 14 per-symbol calls, 2 returned `"data":null` with `"errorMessage":"Error while calling vendor"` (JPM once, TSLA once); JPM succeeded on retry. Each call took 1.7 to 3.9 seconds. Responses carry `cache-control: max-age=0, no-cache, no-store` and no rate-limit headers (live test). — [Nasdaq quote API, JPM](https://api.nasdaq.com/api/quote/JPM/info?assetclass=stocks)
- Intraday chart: `GET https://api.nasdaq.com/api/quote/ADBE/chart?assetclass=stocks` returned 819 points for the last session, from 4:00 AM ET to 7:59 PM ET (about one per minute, pre-market and after-hours included), each `{x: epoch_ms, y: price, z:{dateTime, value}}`, plus `lastSalePrice`, `previousClose`, `volume` (live test). — [Nasdaq chart API, ADBE](https://api.nasdaq.com/api/quote/ADBE/chart?assetclass=stocks)
- Daily history: adding `&fromdate=2025-11-22&todate=2026-11-22` returned 250 daily rows with `open, high, low, close, volume`. `GET https://api.nasdaq.com/api/quote/JPM/historical?assetclass=stocks&fromdate=2026-11-01&todate=2026-11-22&limit=5` returned a table of `date, close, volume, open, high, low` (live test). — [Nasdaq chart API, ADBE, 1 year](https://api.nasdaq.com/api/quote/ADBE/chart?assetclass=stocks&fromdate=2025-11-22&todate=2026-11-22); [Nasdaq historical API, JPM](https://api.nasdaq.com/api/quote/JPM/historical?assetclass=stocks&fromdate=2026-11-01&limit=5&todate=2026-11-22)
- Trade tape: `GET https://api.nasdaq.com/api/quote/{TICKER}/realtime-trades?limit=N` is the "Nasdaq Last Sale (NLS) Plus Volume" tape. On Sunday it returned zero rows with `"message":"Real-Time trades not available"` and "This page will resume updating on Nov 23, 2026 04:00 AM ET" (live test). — [Nasdaq realtime-trades API, ADBE](https://api.nasdaq.com/api/quote/ADBE/realtime-trades?limit=5)
- After-hours prints: `GET https://api.nasdaq.com/api/quote/NVDA/extended-trading?assetclass=stocks&markettype=post` returned 100 individual trades (`time`, `price`, `shareVolume`, for example `19:59:59 $130.0278 10`) plus the after-hours consolidated last trade, volume, high and low, "last updated Nov 20, 2026 08:00 PM ET" (live test). — [Nasdaq extended-trading API, NVDA](https://api.nasdaq.com/api/quote/NVDA/extended-trading?assetclass=stocks&markettype=post)
- Licence: Nasdaq's site terms grant "a personal, limited, revocable, non-exclusive… license to use the Services solely for your personal, non-commercial use" (as quoted in search results; the page timed out on direct fetch). — [Nasdaq Legal Information](https://www.nasdaq.com/legal)

Key-gated free tiers (from docs; not tested)

- Alpaca Basic (free): real-time feed is IEX only; WebSocket limited to **30 symbols**; historical API **200 calls/min**; the plan table lists the equities historical data limit as "Latest 15 minutes" (the most recent 15 minutes are not available). The paid Algo Trader Plus plan is $99/month for all US exchanges. — [Alpaca: About Market Data API](https://docs.alpaca.markets/docs/about-market-data-api)
- Alpaca free detail: "Our free market data offering includes live data only from the IEX exchange"; for SIP data without a subscription "the `end` parameter must be at least 15 minutes old"; latest and snapshot endpoints "require a subscription to be used with the SIP feed". — [Alpaca Market Data FAQ](https://docs.alpaca.markets/docs/market-data-faq)
- Finnhub free: **60 API calls/minute**, WebSocket for **50 symbols**, US coverage only, plus a global cap of 30 calls/second (search summary of Finnhub's pricing and docs pages; both pages are script-rendered and returned no text to a direct fetch). — [Finnhub pricing](https://finnhub.io/pricing); [Finnhub API docs](https://www.finnhub.io/docs/api)
- Twelve Data Basic (free): 8 API credits/minute and 800/day; "Websockets: 8 trial"; licence listed as "Internal non-display usage". — [Twelve Data pricing](https://twelvedata.com/pricing)
- Tiingo Starter (free): 500 unique symbols/month, 50 requests/hour, 1,000 requests/day; internal use only: "you may not display or share the data with another person or organization". — [Tiingo pricing](https://www.tiingo.com/about/pricing)
- Massive (formerly Polygon.io) Stocks Basic: $0, 5 API calls/minute, 2 years of history, end-of-day recency, "Individual use" (search summary of Massive's pages). — [Massive stocks](https://massive.com/stocks); [Massive knowledge base](https://massive.com/knowledge-base/article/on-the-free-basic-plan-when-can-i-pull-the-previous-trading-days-data)
- Alpha Vantage free: "25 API requests per day"; real-time and 15-minute delayed US data are tied to a premium entitlement. — [Alpha Vantage premium](https://www.alphavantage.co/premium/)

Keyless sources that failed

- Yahoo Finance unofficial endpoints were unusable: `https://query1.finance.yahoo.com/v8/finance/chart/ADBE?interval=5m&range=1d`, `/v7/finance/quote`, `/v8/finance/spark` and the `query2` host all returned `HTTP 429 Too Many Requests` on the first request with a browser User-Agent (live test). — [Yahoo Finance chart endpoint](https://query1.finance.yahoo.com/v8/finance/chart/ADBE?interval=5m&range=1d)
- Stooq: the CSV quote URL `https://stooq.com/q/l/?s=adbe.us&f=sd2t2ohlcv&h&e=csv` returned HTTP 404 "The page you requested does not exist or has been moved", and the daily-history CSV URL returned a JavaScript browser-verification page (live test). — [Stooq quote CSV](https://stooq.com/q/l/?s=adbe.us&f=sd2t2ohlcv&h&e=csv)
- Cboe delayed quotes: `https://cdn.cboe.com/api/global/delayed_quotes/quotes/ADBE.json` returned a 307 redirect to a Cloudflare "Attention Required" block page (live test). — [Cboe delayed quotes](https://cdn.cboe.com/api/global/delayed_quotes/quotes/ADBE.json)

### Inferences
- For "(a) price and daily change" on all 415, the only working keyless route is Nasdaq per-symbol `info`, with the screener as a bulk fallback that must be labelled with its date. A sweep of 415 symbols at five concurrent requests takes about 3.5 minutes at the latencies seen; calls need a retry on the vendor error.
- For "(b) chart" on all 415, Nasdaq `chart` gives one-minute intraday and daily OHLCV history without a key. Daily history can be stored once in Postgres and extended by one row per day.
- For "(c) live trades of the underlying", nothing free covers 415 symbols in real time. With a free key, Finnhub (50 symbols) or Alpaca IEX (30 symbols) can stream trades only for the symbols users are viewing right now, by subscribing and unsubscribing on demand. IEX prints are a small share of total volume, so an IEX tape is real but partial and must be labelled "IEX trades".
- Licence is the weak point for every option. Nasdaq's site terms are personal and non-commercial. Twelve Data and Tiingo free tiers forbid display outright. Alpaca's and Finnhub's pages read here do not grant display rights. The team should treat any underlying-market price shown publicly as a licensing risk to accept knowingly for a hackathon, attribute the source and delay, and not present it as an official feed.
- Mapping is by ticker in every source. Strip the trailing `c` from the token symbol; special case BRK.B (`BRK/B` in the Nasdaq screener, `BRK-B` in Pyth). ISIN is not a lookup key in any free source tested; it is useful only as a check that the ticker resolves to the right company.
- Because the per-token price is underlying × multiplier, any underlying quote must be multiplied by the current `multiplier` before it is shown next to a token (SNDKc is the live example at 8×).

### Gaps
- Nasdaq's rate limits are undocumented. Roughly 30 calls over 15 minutes drew no block; the sustainable rate is unknown.
- The correct per-symbol path for BRK.B on `api.nasdaq.com/api/quote/` was not confirmed: `BRK.B` returned the transient vendor error, `BRK-B` and `BRK^B` returned "Symbol not exists".
- Whether the screener is always a day behind or only at weekends is unknown; it was tested once, on a Sunday.
- What `lastSalePrice` means when `marketStatus` is `Closed` is unclear: NVDA showed $128.3744 on `info` against an after-hours consolidated last of $130.0278 on `extended-trading`.
- The `realtime-trades` row format during market hours could not be observed (weekend). `isRealTime` was `false` in every response; whether it turns true intraday or stays delayed is unverified.
- Finnhub's and Alpaca's terms on showing data to end users were not found on the pages read. Finnhub's "personal use" restriction appears only in secondary sources.
- Financial Modeling Prep's pricing page returned HTTP 403; its free tier is unverified.
- Yahoo may work from a server IP with cookie and crumb handling; that was not attempted because it means working around a block.

## 5. On-chain flow data for tokens without pools: what "inflow/outflow" can honestly mean and how to get it for free

### Takeaway
Honest flows exist only for the 90 minted tokens: mints and burns (Transfer from or to the zero address) and change in total supply. The cheapest free design is supply snapshots from the Coinbase list call plus `eth_getLogs` on a free RPC in batches of 10 addresses and 50,000 blocks; Base now produces a block every 0.2 seconds, which makes block-range limits bite ten times harder than older guides assume.

### Cited Findings

What the tokens are on-chain

- Each token is a B20 token, "Base's native token standard for real-world assets, an extension of ERC-20". "Standard ERC-20 methods and events are supported natively." — [Chainlink: Base Tokenized Equities (Coinbase B20)](https://docs.chain.link/data-feeds/tokenized-equity-feeds/coinbase); [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)
- B20 tokens are precompiles: `eth_getCode` on NVDAc returns `0xef` (one byte), and CDP's docs describe events "emitted by individual B20 token precompiles" (live test plus docs). — [Base public RPC via PublicNode](https://base-rpc.publicnode.com); [CDP: Query B20 Events](https://docs.cdp.coinbase.com/data/sql-api/b20-events)
- B20 went live on Base mainnet with the Beryl upgrade on 25 June 2026 at 18:00 UTC. — [CDP: Query B20 Events](https://docs.cdp.coinbase.com/data/sql-api/b20-events)
- Events available per token include `Transfer(address,address,uint256)`, `Memo(address,bytes32)`, `BurnedBlocked`, `Paused`/`Unpaused`, `SupplyCapUpdated`, `MultiplierUpdated(uint256)`, `Announcement` and `EndAnnouncement`. New tokens are announced by `B20Created` on the factory. — [CDP: Query B20 Events](https://docs.cdp.coinbase.com/data/sql-api/b20-events)
- Transfers are policy-gated: allowlists and blocklists "determine whether a transfer is allowed or rejected". — [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)
- Creation and redemption: "Authorized Participants create tokens by delivering the corresponding underlying shares or subscription value"; eligible holders "may redeem tokens for the underlying shares" (token `description` field). — [Coinbase Tokenized Stocks API](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)

Chain facts measured

- Base block time is now **0.2 seconds**: blocks 60,975,271 and 60,985,271 were 2,000 seconds apart, which is 432,000 blocks per day (live test via `eth_getBlockByNumber`). — [Base public RPC](https://mainnet.base.org)
- Standard Transfer logs work for B20 tokens: `eth_getLogs` for NVDAc with topic0 `0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef` returned 154 logs over 500 blocks, 1,158 over 10,000 blocks and 6,104 over 50,000 blocks (about 2.8 hours on a Sunday) (live test). — [PublicNode Base RPC](https://base-rpc.publicnode.com)

Free RPC limits measured

- PublicNode `https://base-rpc.publicnode.com` (keyless): maximum block range 50,000 per `eth_getLogs` (error `-32701 "exceed maximum block range: 50000"` at 500,000); **maximum 10 addresses per filter** (HTTP 403 `"A maximum of 10 addresses is allowed"` when all 415 were passed); a 50,000-block single-token query took 13.7 seconds (live test). — [PublicNode Base RPC](https://base-rpc.publicnode.com)
- `https://mainnet.base.org` (keyless): `eth_getLogs` returned HTTP 429 with headers `x-ratelimit-limit: 5, 5;w=1` and error `-32011 "request limit reached"`; a slow series of `eth_call`s failed on the 20th with `-32007 "25/second request limit reached"` (live test). — [Base public RPC](https://mainnet.base.org)
- 1RPC `https://1rpc.io/base`: "eth_getLogs is limited to 0 - 50 blocks range". `https://base.llamarpc.com` returned HTTP 525 and `https://base.drpc.org` HTTP 400 (live test). — [1RPC Base](https://1rpc.io/base)
- Alchemy free tier: 30,000,000 compute units per month and 300 CU/second; `eth_getLogs` block range on Base is **10 blocks** on Free (unlimited on Pay As You Go); `alchemy_getAssetTransfers` costs 120 CU per call. — [Alchemy pricing plans](https://www.alchemy.com/docs/reference/pricing-plans); [Alchemy eth_getLogs on Base](https://www.alchemy.com/docs/chains/base/base-api-endpoints/eth-get-logs); [Alchemy compute unit costs](https://www.alchemy.com/docs/reference/compute-unit-costs)

Explorers and indexers

- Blockscout could not be tested as asked. `https://base.blockscout.com/api/v2/tokens/0xb20000000000000000000034533ed3961f222cd4`, `/counters`, `/transfers`, `/holders`, `/api/v2/stats` and the Etherscan-style `/api?module=…` routes all returned HTTP 403 with a Cloudflare "Just a moment…" JavaScript challenge, with or without a browser User-Agent (live test). — [Blockscout Base](https://base.blockscout.com/api/v2/tokens/0xb20000000000000000000034533ed3961f222cd4)
- Blockscout's central gateway is not keyless: `https://api.blockscout.com/8453/api/v2/tokens/<address>` returned HTTP 402 `{"error":"Proceed with API key or make a X402 payment to continue"}` (live test). — [Blockscout API gateway](https://api.blockscout.com/8453/api/v2/tokens/0xb20000000000000000000078ee7ce2fE4908108C)
- Blockscout's docs: default limit "300 requests per minute per IP"; "5 rps included in the free plan"; and a banner "PER INSTANCE API WILL BE DEPRECATED JULY 1" (no year given). — [Blockscout: requests and limits](https://docs.blockscout.com/devs/apis/requests-and-limits)
- Etherscan API v2: Base Mainnet (8453) is "Paid tier only". The free tier is 3 calls/second and 100,000 calls/day on selected chains; daily caps are enforced from 3 November 2026. — [Etherscan supported chains](https://docs.etherscan.io/supported-chains); [Etherscan rate limits](https://docs.etherscan.io/rate-limits)
- Coinbase Developer Platform SQL API: indexes Base mainnet with "< 250ms end-to-end from tip of chain"; **1,000 free queries every month**, then $0.0083 per query; default 2 queries/second per project; the REST API "uses free API keys"; the SQL Playground needs none. — [CDP SQL API](https://docs.cdp.coinbase.com/data/sql-api/welcome)
- CDP decodes "all B20-related events" into `base.events`, with columns `event_name`, `event_signature`, `parameters` (a map such as `{"from":…, "to":…, "value":…}`), `address`, `block_timestamp`. Filter on `event_signature` first, then `address`. — [CDP: Query B20 Events](https://docs.cdp.coinbase.com/data/sql-api/b20-events); [CDP SQL API schema](https://docs.cdp.coinbase.com/data/sql-api/schema)
- Dune's free tier is now view-only with no API access; new accounts get a 14-day trial with 2,500 credits (search summary of Dune's docs; third-party pages still describe a free API). — [Dune pricing FAQs](https://docs.dune.com/learning/how-tos/pricing-faqs)
- Envio HyperSync has a free tier on fair-use rate limits with a free API token; requests over the limit get HTTP 429. Base is supported at `https://base.hypersync.xyz` (pricing page plus search summary). — [Envio HyperSync pricing](https://envio.dev/pricing/hypersync); [Envio Base](https://envio.dev/chains/base)

### Inferences

What each flow definition honestly means

- Mints and burns are the truest "inflow/outflow": a mint is an Authorized Participant creating tokens against delivered shares, a burn is a redemption. Label them "Created" and "Redeemed", in tokens and in USD at the reference price at that time.
- Change in `total_supply` over 24 hours and 7 days is the same quantity netted, and is the cheapest to compute. Label it "Net issuance".
- Wallet-to-wallet transfers are not flows in or out of the asset. They can be shown as "Transfers" (count and volume) but should not be called inflow.
- Net flow into DEX pools is meaningful only for pooled tokens and overlaps with swap volume; treat it as a pool statistic.
- Holder count has no free keyless source that worked today. It can be derived by replaying all Transfer logs, which is cheap for most tokens and heavy for NVDAc-class tokens (about 50,000 transfers a day at the rate seen).

Recommended design (all free)

1. Universe. Every 5 minutes call `GET https://api.coinbase.com/v1/tokenized-stocks?page_size=500`. Upsert all 415 rows. Store a `supply_snapshots(token, ts, total_supply, multiplier)` row per token when the value changes, plus one row per hour. Net issuance for 24 hours and 7 days is a subtraction between snapshots. This alone covers definition (2) for every token with no RPC.
2. Tracked set. Track logs only for tokens with `total_supply > 0` or a `first_mint_date` (90 today). Add a token when its supply first appears.
3. Incremental polling. Group the tracked addresses in tens (9 groups today). Every 1 to 5 minutes, for each group, call `eth_getLogs` twice on PublicNode from `last_block + 1` to `head`: once with topics `[Transfer, 0x000…0]` (mints) and once with `[Transfer, null, 0x000…0]` (burns). That is 18 calls per cycle. Keep `last_block` per group in Postgres. Never request more than 50,000 blocks (2.8 hours); if the worker was down longer, loop in 50,000-block steps.
4. One-off backfill. The first mint was 2026-08-12, about 102 days ago. If the 0.2-second block time held for the whole period, that is about 44 million blocks, or about 880 windows of 50,000 blocks. Start each token at its own `first_mint_date` to cut this down. Worst case is about 880 × 9 groups × 2 queries ≈ 16,000 calls. Most windows return quickly, but a busy token's 50,000-block window took 13.7 seconds in testing, so plan for a few hours, run once.
5. Cheaper backfill alternative. With a free CDP API key, one SQL query per token group returns all mints and burns since launch, well inside the 1,000 free queries per month. Use CDP for backfill and reconciliation, PublicNode for the live tail.
6. Reconciliation. For each token, sum of mints minus sum of burns should equal `totalSupply()`. Check daily and alert on mismatch; this guards against missed windows.
7. Do not use `mainnet.base.org` for log scans (5 requests/second on `eth_getLogs` as observed) or Alchemy's free tier for `eth_getLogs` (10 blocks is two seconds of chain).

Sample queries

- Mints for up to 10 tokens over one window (PublicNode):
  `curl -s https://base-rpc.publicnode.com -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"eth_getLogs","params":[{"address":["0xb20000000000000000000078ee7ce2fE4908108C"],"topics":["0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef","0x0000000000000000000000000000000000000000000000000000000000000000"],"fromBlock":"0x3A1CC67","toBlock":"0x3A28FB7"}]}'` (blocks 60,935,271 to 60,985,271, a 50,000-block window ending at the head seen during testing)
- Burns: same call with topics `[Transfer, null, 0x000…0]`. Amount is `data` as a uint256 divided by 1e8; recipient or redeemer is the other indexed topic.
- Supply: `eth_call` `totalSupply()` selector `0x18160ddd`; share-equivalent supply is `totalSupplyUI()` per the B20 interface.
- CDP SQL, mints and burns for one token (built from the documented schema; not executed here):
  `SELECT block_timestamp, transaction_hash, parameters['from'] AS src, parameters['to'] AS dst, parameters['value'] AS raw FROM base.events WHERE event_signature = 'Transfer(address,address,uint256)' AND address = '0xb20000000000000000000078ee7ce2fe4908108c' AND (parameters['from'] = '0x0000000000000000000000000000000000000000' OR parameters['to'] = '0x0000000000000000000000000000000000000000') ORDER BY block_timestamp`
- CDP SQL, multiplier history: same table with `event_signature = 'MultiplierUpdated(uint256)'`.

### Gaps
- Blockscout's token transfers and holders endpoints on `base.blockscout.com` could not be exercised: every request was stopped by a Cloudflare challenge. Whether a server in another network, or a free Blockscout API key, gets through was not tested (no sign-ups allowed). The year of the "per instance API deprecated July 1" notice is not stated.
- The multi-address mint and burn query was not run successfully end to end: `mainnet.base.org` rate-limited it and PublicNode rejected 415 addresses. The 10-address form follows from PublicNode's error message but was only verified with a single address.
- The `mainnet.base.org` limits may be understated or overstated here: the research machine's IP may have been sharing quota with other processes. The headers are quoted as received.
- It is not known whether Base ran 0.2-second blocks for the whole period since August 2026; the backfill block count assumes it did.
- The CDP SQL queries were written from the schema docs and not executed (the REST API needs a key). The map-access syntax and address casing should be checked in the keyless SQL Playground.
- Whether Alchemy's `alchemy_getAssetTransfers` indexes B20 precompile transfers is unverified.
- QuickNode and Infura free tiers, The Graph, Goldsky, Ponder and Flipside were not checked in detail. Goldsky's free tier is described inconsistently across its own pages. A self-hosted Ponder indexer would still depend on one of the RPCs above.
- No source of known exchange or custodian wallet labels for these tokens was found, so "flows to exchanges" cannot be computed honestly yet.

## 6. Pooled tokens: best free source of swaps and buy/sell volume

### Takeaway
GeckoTerminal's keyless API gives price, liquidity, 24-hour buys and sells, OHLCV candles and the last 300 trades per pool, and worked for NVDAc; DexScreener gives pair price and 24-hour buy and sell counts but has no trades endpoint. For a complete tape, read pool Swap logs from the RPC.

### Cited Findings
- `GET https://api.geckoterminal.com/api/v2/networks/base/tokens/0xb20000000000000000000078ee7ce2fE4908108C/pools?page=1` returned 20 pools for NVDAc. Top pool: Aerodrome Slipstream NVDAc/USDC 0.033% at `0xf668e21993f0acd7ab00bb1cfbaed0df28a3c8ec`, price $134.68, liquidity $1.64M, 24-hour volume $15.1M, 24-hour transactions 7,435 buys and 6,150 sells, 1,009 buyers and 816 sellers. Others included NVDAc/WETH on Aerodrome ($1.6M volume) and two Uniswap v3 pools (live test). — [GeckoTerminal token pools, NVDAc](https://api.geckoterminal.com/api/v2/networks/base/tokens/0xb20000000000000000000078ee7ce2fE4908108C/pools?page=1)
- Trades: `GET https://api.geckoterminal.com/api/v2/networks/base/pools/0xf668e21993f0acd7ab00bb1cfbaed0df28a3c8ec/trades` returned 300 trades, each with `block_number, block_timestamp, tx_hash, tx_from_address, kind (buy/sell), from_token_amount, to_token_amount, price_to_in_usd, volume_in_usd`. For this busy pool the 300 trades spanned only 22:18:39 to 22:47:23 UTC, about 29 minutes (live test). — [GeckoTerminal pool trades](https://api.geckoterminal.com/api/v2/networks/base/pools/0xf668e21993f0acd7ab00bb1cfbaed0df28a3c8ec/trades)
- Candles: `GET …/pools/{pool}/ohlcv/minute?aggregate=5&limit=5` returned `[timestamp, open, high, low, close, volume]` rows (live test). — [GeckoTerminal OHLCV](https://api.geckoterminal.com/api/v2/networks/base/pools/0xf668e21993f0acd7ab00bb1cfbaed0df28a3c8ec/ohlcv/minute?aggregate=5&limit=5)
- Batch price: `GET https://api.geckoterminal.com/api/v2/simple/networks/base/token_price/{addr1},{addr2}?include_24hr_vol=true` returned NVDAc $134.68 with 24-hour volume $16.78M, and `null` for the unminted ADBEc (live test). — [GeckoTerminal simple token price](https://api.geckoterminal.com/api/v2/simple/networks/base/token_price/0xb20000000000000000000078ee7ce2fE4908108C,0xb20000000000000000000034533ed3961f222cd4?include_24hr_vol=true)
- GeckoTerminal responses carry `cache-control: max-age=30, public, must-revalidate, s-maxage=60` (live test). — [GeckoTerminal token pools, NVDAc](https://api.geckoterminal.com/api/v2/networks/base/tokens/0xb20000000000000000000078ee7ce2fE4908108C/pools?page=1)
- GeckoTerminal's public API needs no key and is limited to 30 calls per minute; it is described as Beta; higher limits need a paid CoinGecko plan (search summary of CoinGecko's docs). — [CoinGecko: keyless public API](https://docs.coingecko.com/docs/keyless-public-api)
- DexScreener: `GET https://api.dexscreener.com/tokens/v1/base/0xb20000000000000000000078ee7ce2fE4908108C` returned one pair (Aerodrome NVDAc/USDC) with `priceUsd` 134.30, 24-hour `txns {buys: 7486, sells: 6192}`, volume $15.2M and liquidity $1.64M. No rate-limit headers were returned (live test). — [DexScreener tokens endpoint](https://api.dexscreener.com/tokens/v1/base/0xb20000000000000000000078ee7ce2fE4908108C)
- DexScreener's reference lists no trades or swaps endpoint. It states 60 requests/minute for profile, boost and meta endpoints; the pairs and tokens endpoints show no limit text on the page. — [DexScreener API reference](https://docs.dexscreener.com/api/reference)
- The DEX price is a separate thing from the oracle: aggregators "track the token's live market price from the DEXs where the B20 trades, which runs 24/7 whenever the secondary market is active". — [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)

### Inferences
- GeckoTerminal is the best free source for pooled tokens: one call per token for pools and 24-hour buy and sell counts, one per pool for trades. At 30 calls a minute, 33 pooled tokens can be refreshed about once a minute for one endpoint, or every two to three minutes for pools plus trades. Cache at least 30 to 60 seconds, matching their cache headers.
- 300 trades is under half an hour for NVDAc. For a continuous tape or exact buy and sell volume on busy pools, read Swap logs for the pool address from PublicNode (same 50,000-block and 10-address limits) and classify direction from the signed amounts.
- DexScreener returned only one pair for NVDAc where GeckoTerminal returned 20 pools, so DexScreener under-reports venues for these tokens in this endpoint.
- On Sunday the NVDAc DEX price ($134.68) sat 3.7% above the frozen 24/5 Chainlink value ($129.82) and 1.0% above the 24/7 feed ($133.40). A weekend "premium" against the 24/5 reference is mostly staleness of the reference and should be labelled as such.

### Gaps
- The 300 requests/minute figure often quoted for DexScreener pairs and tokens endpoints, and a 30-address batch size, appear only in secondary sources; the official page did not show them.
- GeckoTerminal's attribution and commercial-use terms were not found; the old API guide now redirects to CoinGecko's docs.
- The claim that 33 tokens have pools comes from the brief and was not re-counted here (it would take about 90 GeckoTerminal calls).

## 7. How other tokenized-stock front ends label price, NAV and last trade, and how to label an underlying price honestly

### Takeaway
The clearest published convention is Coinbase and Base's own: the Chainlink value is a "NAV/reference value", explicitly "not a live bid/ask or execution price", and the DEX price is the "market price". rwa.xyz shows NAV and Price as two separate fields; Ondo separates a displayed "main" price from the "quote price" you actually trade at.

### Cited Findings
- Coinbase and Base call the Chainlink value a "Chainlink-based NAV/reference value" and say "`nav_price` is not a live bid/ask or execution price"; consumers must read the timestamp and "apply staleness bounds". — [Base: Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)
- Base names two valid ways to value a token: "directly reading the token's market price from a provider that tracks the B20 asset" and "reading the underlying reference price and applying the multiplier calculation manually". — [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)
- The feed value is a total-return value: "Token Price = Underlying Equity Market Price × Multiplier"; "One B20 token does not permanently equal one share". — [Chainlink: Base Tokenized Equities (Coinbase B20)](https://docs.chain.link/data-feeds/tokenized-equity-feeds/coinbase)
- For history, "reconstruct the series consistently by applying the multiplier history if starting from raw share prices", using `UIMultiplierUpdated` events dated by `effectiveAtTimestamp`. — [Base: Tokenized Stocks on Base](https://docs.base.org/specifications/b20/tokenized-stocks-on-base)
- To show a holder's position in share terms, read `balanceOfUI`, which applies the current multiplier. — [Base: Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)
- rwa.xyz asset pages list NAV and Price as separate fields; the NVDAon page showed NAV $213 against Price $220 (search summary of the page). — [rwa.xyz: NVDAon](https://app.rwa.xyz/assets/nvidia-ondo-tokenized)
- Ondo Global Markets: the displayed main price is Ondo's estimate of the underlying's midpoint times shares per token, and it can differ from the "quote price" received when actually buying or selling (search summary of Ondo's docs). — [Ondo: Token & Quote Pricing](https://docs.ondo.finance/ondo-global-markets/token-and-quote-pricing)
- Chainlink uses the same multiplier model for Ondo and Robinhood tokenized equities. — [Chainlink: Tokenized Equity Feeds](https://docs.chain.link/data-feeds/tokenized-equity-feeds)
- Coinbase's required disclosure: tokens "are available only to persons in eligible jurisdictions outside of the United States". — [Base: Tokenized Stocks API overview](https://docs.base.org/sdks/tokenized-stocks/overview)

### Inferences
Suggested labels, each carrying a source and a time:

- Chainlink value (13 tokens): "Reference price (NAV) · Chainlink, 24/5 · updated Fri 20 Nov 23:42 UTC". On weekends add "Market closed, holding last value".
- Chainlink 24/7 value (3 tokens), if shown at all: "Weekend reference · Chainlink 24/7, derived from perpetual futures". Never call it a stock price.
- DEX value (pooled tokens): "Onchain price · Aerodrome NVDAc/USDC · last trade 22:47 UTC". Show premium or discount only against a reference that is fresh, otherwise write "reference is stale".
- Underlying stock (all 415): "Underlying: ADBE on Nasdaq · last sale $217.71 · Fri 20 Nov close · delayed · source Nasdaq". Then, on a separate line, "Per token: $217.71 × multiplier 1.0000 = $217.71 (estimate, not a token price)". For SNDKc the line would read "× multiplier 8".
- Unminted tokens (325): "No tokens issued yet". Show the underlying line only; hide flows, trades and holders rather than showing zeros that look like data.
- Flows: "Created" and "Redeemed" (mints and burns), "Net issuance 24h / 7d" (supply change), each "Source: Base onchain".
- Daily change: say what it is the change of. "Underlying stock, vs previous close" is different from "Onchain price, 24h".

### Gaps
- Coinbase's own asset pages returned HTTP 403, so their on-page labels (price, NAV, last trade) are unverified.
- No source was found describing how xStocks or Kraken label price against NAV in their interfaces.
- The rwa.xyz and Ondo points come from search summaries, not from reading the pages directly.

## 8. Best free real source per need: recommended stack and coverage

### Takeaway
With no budget, every one of the 415 pages can show a real underlying last sale, daily change and chart from Nasdaq's keyless API (with a licence caveat), the 90 minted tokens can show real issuance flows from the Coinbase list plus on-chain logs, and pooled tokens can show real on-chain trades; a live trade tape of the underlying stock for all 415 is not available for free.

### Cited Findings
- Coverage of each candidate source against the 415 tokens, as measured: Nasdaq screener 415; Pyth catalogue 253 (prices paywalled); Chainlink feeds and Coinbase `nav_price` 13; tokens with any supply 90. — [Nasdaq screener API](https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=25&offset=0&download=true); [Hermes feed list](https://hermes.pyth.network/v2/price_feeds?asset_type=equity); [Chainlink directory](https://reference-data-directory.vercel.app/feeds-ethereum-mainnet-base-1.json); [Coinbase list](https://api.coinbase.com/v1/tokenized-stocks?page_size=500)
- Pyth Hermes needs a paid key; equities are $5,000/month. — [Pyth Core Upgrade docs](https://docs.pyth.network/price-feeds/core/upgrade/preparing); [Pyth blog](https://www.pyth.network/blog/the-pyth-core-upgrade)
- Nasdaq hours as stated by its own responses: the trade tape resumes at 04:00 AM ET on trading days; after-hours data is updated until 08:00 PM ET. — [Nasdaq realtime-trades API](https://api.nasdaq.com/api/quote/ADBE/realtime-trades?limit=5); [Nasdaq extended-trading API](https://api.nasdaq.com/api/quote/NVDA/extended-trading?assetclass=stocks&markettype=post)
- Chainlink 24/5 feeds hold their last value from Friday 20:00 ET to Sunday 20:00 ET and on holidays. — [Chainlink: Tokenized Equity Feeds](https://docs.chain.link/data-feeds/tokenized-equity-feeds)

### Inferences

Recommended source per need

| Need | Tokens | Source | Freshness and hours | Caveat |
| - | - | - | - | - |
| (a) Reference price | 13 with a feed | Chainlink `latestRoundData()` on Base (same value as Coinbase `nav_price`) | 0.5% deviation, 24/5; frozen on weekends | On-chain verifiable; label as reference |
| (a) On-chain price | Pooled tokens | GeckoTerminal token pools / simple price | 24/7, cached 30 to 60 s | 30 calls/min |
| (a) Underlying last sale and daily change | All 415 | Nasdaq `quote/{T}/info`; screener as bulk fallback | Trading days 04:00 to 20:00 ET; `isRealTime:false`; screener a day behind when tested | Undocumented; personal, non-commercial terms; retry on vendor error |
| (b) Intraday chart | All 415 | Nasdaq `quote/{T}/chart` (about 1-minute points, extended hours included) | Last session | Same caveat |
| (b) History | All 415 | Nasdaq `chart` with `fromdate`/`todate`, or `historical` | Daily OHLCV | Apply multiplier history for token-equivalent series |
| (b) Token chart | Pooled tokens | GeckoTerminal OHLCV | 24/7 | Per pool |
| (c) Live trades, token | Pooled tokens | GeckoTerminal trades (last 300) or pool Swap logs | Real time | 300 trades can be under 30 minutes |
| (c) Live activity, token | 90 minted | Transfer logs via PublicNode | Real time | Transfers are not trades |
| (c) Live trades, underlying | Viewed symbols only | Nasdaq `realtime-trades` (keyless) or Finnhub / Alpaca IEX WebSocket (free key, 50 / 30 symbols) | Market hours | No free full-coverage tape; licence unclear |
| (d) Net issuance 24h / 7d | All 415 (non-zero for 90) | Coinbase list `total_supply` snapshots | Poll every 5 minutes | Token units; multiply by multiplier for shares |
| (d) Created / redeemed | 90 minted | Mint and burn logs via PublicNode; CDP SQL for backfill | Real time | 10 addresses and 50,000 blocks per call |

Implementation order

1. Supply snapshots from the Coinbase list (one keyless call, immediate value for flows on every page).
2. Nasdaq per-symbol worker: sweep 415 symbols every few minutes in market hours, hourly otherwise; cache in Postgres with `as_of` and `source`; charts fetched on demand and cached.
3. Extend the Chainlink reader from 11 to 13 feeds.
4. Mint and burn log worker on PublicNode for the 90 minted tokens, with a one-off backfill.
5. Page states: unminted ("No tokens issued yet"), minted without pool (reference or underlying price, issuance flows, transfers), pooled (on-chain price, trades, flows).

Risks to state to the team

- The Nasdaq endpoint can change or block without notice and its terms do not permit commercial redistribution. Keep the source behind one adapter so a licensed feed can replace it.
- Do not show an underlying price as the token's price. Show it as the underlying, with the multiplier applied on a separate, labelled line.
- No free option makes a price for the other 402 tokens verifiable on Base: Pyth pull updates are paywalled and Chainlink has no feed for them.

### Gaps
- The sustainable request rate against Nasdaq for a 415-symbol sweep was not established.
- Intraday behaviour of every source during US market hours was not observed; all tests ran on a Sunday.
- No free source with explicit rights to display real-time or delayed US equity prices to the public was found.
