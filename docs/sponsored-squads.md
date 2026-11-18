# Sponsored squads (Allowance)

One person funds another with USDC and sets the rules. Inside the rules the member buys tokenized stock
on their own. Outside them, the buy pauses and the sponsor approves or declines. Nobody but the member
ever receives stock; nobody but the sponsor ever gets USDC back. Stokd's server never holds a key.

Uses: a parent and a teenager, a friend group with one treasurer, a club, a creator funding followers,
a judges' squad for the hackathon.

This file is the contract between the four workstreams (contract, backend, mobile, web). If you need to
change a signature, change it here first.

## Contract: `contracts/src/Allowance.sol`

Inherits `SwapBase` (same router and USDC as Squad), `Ownable` (pause only), `ReentrancyGuard`. Solidity
0.8.28, OpenZeppelin as in Squad.sol. Same swap discipline: the router calldata comes from the caller and
is checked by balances; `minOut` must be > 0.

```solidity
struct Grant {
    address sponsor;
    address member;
    uint256 balance;        // USDC still held for this grant
    uint256 weeklyCap;      // most the member may spend per rolling 7 days without approval (0 = no limit)
    uint256 perBuyCap;      // most one buy may be without approval (0 = no limit)
    uint64  weekStart;      // start of the current 7-day window
    uint256 spentThisWeek;
    bool    allowAll;       // true: any stock passes the allowed-list check
    bool    closed;
}

struct Request {
    uint256 grantId;
    address stock;
    uint256 amount;         // USDC base units
    uint8   status;         // 0 pending, 1 approved (bought), 2 declined, 3 cancelled
}

// --- sponsor ---
function open(address member, uint256 deposit, uint256 weeklyCap, uint256 perBuyCap, address[] calldata allowed) external returns (uint256 grantId);
    // allowed empty => allowAll = true. Pulls `deposit` USDC from msg.sender (may be 0 to set rules first).
function topUp(uint256 grantId, uint256 amount) external;
function setRules(uint256 grantId, uint256 weeklyCap, uint256 perBuyCap, address[] calldata allowed, bool allowAll) external;
    // replaces the allowed set: emits StockAllowed(grantId, stock, false) for removed and (…, true) for added.
function approve(uint256 requestId, uint256 minOut, bytes calldata swapData) external;   // executes the buy, bypasses caps
function decline(uint256 requestId) external;
function withdraw(uint256 grantId, uint256 amount) external;
function close(uint256 grantId) external;   // withdraws the whole balance, cancels pending requests, closed = true

// --- member ---
function buy(uint256 grantId, address stock, uint256 amount, uint256 minOut, bytes calldata swapData) external;
    // reverts OverWeeklyCap / OverBuyCap / StockNotAllowed when outside the rules; otherwise swaps and pushes stock to member
function request(uint256 grantId, address stock, uint256 amount) external returns (uint256 requestId);
function cancel(uint256 requestId) external;

// --- views ---
function getGrant(uint256 grantId) external view returns (Grant memory);
function getRequest(uint256 requestId) external view returns (Request memory);
function isAllowed(uint256 grantId, address stock) external view returns (bool);
function remainingThisWeek(uint256 grantId) external view returns (uint256);   // weeklyCap == 0 => type(uint256).max
function nextGrantId() external view returns (uint256);
function nextRequestId() external view returns (uint256);

// --- events ---
event GrantOpened(uint256 indexed grantId, address indexed sponsor, address indexed member, uint256 deposit, uint256 weeklyCap, uint256 perBuyCap, bool allowAll);
event GrantToppedUp(uint256 indexed grantId, uint256 amount);
event RulesSet(uint256 indexed grantId, uint256 weeklyCap, uint256 perBuyCap, bool allowAll);
event StockAllowed(uint256 indexed grantId, address indexed stock, bool allowed);
event Bought(uint256 indexed grantId, address indexed member, address indexed stock, uint256 usdcIn, uint256 stockOut, uint256 requestId);  // requestId 0 for a direct buy
event Requested(uint256 indexed requestId, uint256 indexed grantId, address indexed member, address stock, uint256 amount);
event RequestResolved(uint256 indexed requestId, uint256 indexed grantId, uint8 status);   // 1 approved, 2 declined, 3 cancelled
event GrantWithdrawn(uint256 indexed grantId, uint256 amount);
event GrantClosed(uint256 indexed grantId);
event PausedSet(bool paused);

// --- errors ---
error IsPaused(); error BadParams(); error NoSuchGrant(); error NotSponsor(); error NotMember(); error GrantIsClosed();
error InsufficientBalance(); error OverWeeklyCap(); error OverBuyCap(); error StockNotAllowed(); error NoSuchRequest(); error NotPending();
```

Rules of the week window: when `block.timestamp >= weekStart + 7 days`, reset `weekStart = block.timestamp`
and `spentThisWeek = 0` before checking. Approved buys do not count against the weekly cap. `buy` and
`approve` both reduce `balance` by `amount` and emit `Bought`. Stock goes to `member` via `_push` (parked
if the token refuses). Swap calldata beneficiary is the Allowance contract itself, like Squad.fill.

Pause: owner can pause `open`, `topUp`, `buy`, `request`, `approve`. `withdraw`, `close`, `decline`,
`cancel`, `claimOwed` can never be paused.

Deploy script `script/DeployAllowance.s.sol`: Base mainnet only, same ROUTER and USDC constants as
Deploy.s.sol, owner from `OWNER` env or deployer.

## Backend

- `env.ALLOWANCE_ADDRESS` (optional address). `/v1/config` returns `allowance: string | null`.
- `chain/abi.ts`: `allowanceAbi` with the events and functions above.
- Indexer: add the contract to the watched set when configured; one `case` per event. Tables:

```
allowances        (chain_id, grant_id) pk; sponsor, member, balance, weekly_cap, per_buy_cap, allow_all, closed,
                  week_start, spent_this_week, created_tx, created_at, updated_at
allowance_stocks  (chain_id, grant_id, stock) pk; allowed bool
allowance_requests(chain_id, request_id) pk; grant_id, member, stock, amount, status ('pending'|'approved'|'declined'|'cancelled'),
                  created_tx, created_at, resolved_tx, resolved_at
allowance_buys    (chain_id, tx, log_index) pk; grant_id, member, stock, usdc_in, stock_out, request_id, at
```

- Pushes (dedupe through `notificationsSent`): `Requested` → sponsor: "@handle wants $25 of NVDA" with
  data `{ kind: 'allowance_request', requestId }`; `RequestResolved` → member: "Approved" / "Declined";
  `GrantOpened` → member: "@sponsor funded you $50 to invest".
- Routes (all under `requireAuth`):
  - `GET /v1/me/allowances` → `{ sponsored: AllowanceView[], received: AllowanceView[] }`
  - `GET /v1/allowances/:grantId` → `AllowanceView & { requests: RequestView[], buys: BuyView[] }`
  - `GET /v1/allowances/:grantId/swap?stock=0x…&amount=<usdc units>&slippageBps=100` → `{ quote, swapData, minOut }`
    Router calldata with the Allowance contract as beneficiary (reuse `market/swap.ts`; look at how Squad fill
    data is built, or add a `beneficiary` parameter to the existing builder). Caller must be the grant's
    member or sponsor.

```ts
type AllowanceView = {
  grantId: string; sponsor: PublicUser & { address }; member: PublicUser & { address };
  balance: string; weeklyCap: string; perBuyCap: string; allowAll: boolean; closed: boolean;
  spentThisWeek: string; weekStart: string; remainingThisWeek: string;   // computed with the same 7-day reset rule
  allowed: { address: string; symbol: string | null; name: string | null; icon: string | null }[];
  pendingRequests: number; createdAt: string;
};
type RequestView = { requestId: string; grantId: string; stock: { address; symbol; name; icon; decimals }; amount: string; status: 'pending'|'approved'|'declined'|'cancelled'; createdAt: string; resolvedAt: string | null };
type BuyView = { tx: string; stock: { address; symbol; name; icon; decimals }; usdcIn: string; stockOut: string; requestId: string | null; at: string };
```

## Mobile (Expo app)

- `lib/api.ts`: `fetchMyAllowances`, `fetchAllowance(id)`, `fetchAllowanceSwap(id, stock, amount)`, `AppConfig.allowance`.
- `lib/allowanceChain.ts`: viem calldata builders: `openCalls` (USDC approve if short + `open`), `topUpCalls`,
  `setRulesCall`, `buyCall`, `requestCall`, `approveCall`, `declineCall`, `withdrawCall`, `closeCall`, `cancelCall`.
  All sent through `sendBaseCalls` like squads.
- Screens (route names in `src/app`):
  - `/sponsor/new`  Fund someone: pick a person (reuse user search), deposit, weekly cap, per-buy cap,
    allowed stocks (multi-select from the stock list, "Any stock" toggle). Review, then wallet approves.
  - `/sponsor/[grantId]`  Grant page for both sides: balance, remaining this week, rules, pending requests
    (sponsor sees Approve / Decline), buys so far, Top up / Withdraw / Close for the sponsor.
  - Requests arrive by push; tapping opens `/sponsor/[grantId]`.
- Member buying: in `TradeSheet`, when the signed-in wallet has an open grant, show a "Pay with" row:
  "My wallet" or "@sponsor's allowance · $X left this week". With the allowance selected, the buy calls
  `buy` when inside the rules (check client-side with `remainingThisWeek`, `perBuyCap`, `allowed`), otherwise
  the button reads "Ask @sponsor" and calls `request`. Sell is wallet-only.
- Home: a card "From @sponsor · $X to invest this week" for members; "You fund @member" for sponsors.
- Settings → Funds: "Fund someone" row linking to `/sponsor/new`.
- Squads tab filter "Sponsored" lists the grants you are in.

## Web (`apps/web`)

- Landing already has the "Next up · Sponsored squads" panel; once live, drop "Next up".
- Web app: `/sponsor` becomes the sponsor console: your grants, pending requests with Approve / Decline
  (Base Account SDK sends the calls), Fund someone form. `/portfolio` shows allowances you receive.

## Copy rules

Plain, calm, no exclamation marks. "Allowance" in code; in the UI say "funded you", "your people",
"rules". Always: tokenized stocks track a price and give no ownership; nothing is advice.
