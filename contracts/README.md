# Stokd contracts

Two Solidity contracts for Base mainnet, built and tested with Foundry.

| Contract | What it does |
| --- | --- |
| `Squad` | Escrows seat payments, runs the single buy, splits the stock to each member's own wallet, refunds if it never fills. |
| `Boost` | Holds a sponsor's USDC, buys bonus stock when a squad fills, locks it for seven days, pays it out or redistributes it. |

Stokd never custodies anything. Money is only ever in the contract (escrow), in a member's wallet, or (for
a bonus) locked in `Boost`. Nobody, including the owner, can send it anywhere else.

## Setup

```bash
cd contracts
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts --no-git   # lib/ is not committed
forge build
forge test                                  # 53 unit tests, all mocks, no network
forge test --match-contract ForkTest -vv    # 4 tests against real Base mainnet (USDC, a real pool, the real router)
```

Set `BASE_RPC_URL` to use your own RPC for the fork tests (default `https://mainnet.base.org`).

## How a buy works

1. `createSquad(stock, seats, seatPrice, deadline, gate)`. A solo buy is a squad with one seat.
2. Each member `takeSeat(id)` (or `coverSeat(id, friend)`), which pulls their USDC into escrow.
3. When the last seat is taken, a member calls `fill(...)`. The app first asks Velora's API for swap
   calldata with the Squad contract as the beneficiary, and passes it in with a minimum output (the 1%
   price guard). Squad then:
   - approves the router for exactly the pooled USDC and nothing more, and calls the fixed router,
   - checks from its own balances that **exactly** that much USDC left and **at least** `minStockOut`
     arrived (so bad calldata can only make the buy fail, never lose money),
   - sends each member their share pro rata to what their seat cost (last member takes rounding dust).
4. Never filled? After the deadline anyone can call `refund(id)`; each payer is paid back.

The router is `0x6A000F20005980200259B80c5102003040001068` (Velora Augustus v6.2 on Base), set at deploy
and immutable.

## Boost

`fundPool` (sponsor deposits USDC and sets stock, rate up to 20%, cap per buyer, optional gate, window up
to 90 days) -> `fill(..., poolId, boostSwapData, boostMinOut)` makes Squad call `Boost.claimFor`, which buys
the bonus and locks it per member -> after 7 days anyone calls `vest`. If a member's wallet holds less
stock than the squad delivered, `forfeit` (or `vest`) gives their bonus to the squadmates who still hold.
After the window the sponsor calls `withdrawUnspent`.

## Safety design

- **No admin path to funds.** The Squad owner can only pause *new* squads and seats and set a ceiling on
  one seat (starts at $250). `fill` and `refund` can never be paused. Boost's ownership is renounced at
  deploy.
- **Refund can't be blocked.** A payout that fails (a USDC blocklist, a stock token refusing a wallet) is
  parked for that address (`claimOwed`) instead of reverting everyone else's payout.
- **Fill can't be stuck.** After the last seat only members may fill for one hour (so a stranger can't pick
  the slippage); after that anyone can. A full squad nobody fills is refundable a day past its deadline.
- **Reentrancy:** every state-changing entry point is `nonReentrant`, and state is updated before external calls.

## Known limits (be honest about these)

- **Not audited.** Hold small amounts until it has been reviewed. The seat ceiling is there for this.
- **Slippage is set by whoever fills.** Members fill first, and the app sets the minimum from a fresh quote, but
  a malicious member could pick a loose minimum. Squads are small and filled by people who share the loss.
- **"Still holding" is a balance check.** A member can move stock out and back around the moment it is
  checked; a bonus can't be made unforgeable without custody.
- **Stock tokens are native B20 tokens.** Foundry's EVM can't run them (their code starts with `0xef`), so the
  tests use a mock and WETH. That is why the first mainnet buy must be a small live smoke test (below).
- Boost-eligible squads are capped at 32 seats (keeps the loops bounded). Bigger squads fill without a pool.
- Legal review is still needed before real users, as the PRD says (boost forfeit rule, escrow).

## Deploy to Base mainnet

```bash
export DEPLOYER_KEY=0x...   # a fresh key, funded with ~0.002 ETH on Base. Never commit it.
export OWNER=0x...          # who ends up owning Squad (pause/ceiling). Not the deployer.
forge script script/Deploy.s.sol --rpc-url https://mainnet.base.org            # simulate
forge script script/Deploy.s.sol --rpc-url https://mainnet.base.org --broadcast --verify   # for real
```

Then put the printed addresses in `apps/backend/.env` and on Railway (`SQUAD_ADDRESS`, `BOOST_ADDRESS`,
`INDEXER_START_BLOCK` = the deploy block) and in the mobile app.

### Smoke test before anyone else uses it

Create a one-seat squad for a real stock (NVDAc, say) for $1, take the seat, `fill` with real Velora
calldata, and check the stock arrives in your wallet. Then try a refund on a second squad. Only then
invite anyone.
