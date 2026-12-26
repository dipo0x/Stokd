# Security

Stokd handles people's wallets, stocks and money. If you find a way to break that, thank you: please tell us
privately first, so it can be fixed before anyone is hurt.

## Reporting a vulnerability

Use GitHub's private reporting: **[Report a vulnerability](https://github.com/dipo0x/Stokd/security/advisories/new)**.
Please don't open a public issue, post it, or try it against other people's accounts or funds.

Include what you can:

- what an attacker could do, and to whom (one account, every account, the contracts, the treasury)
- the steps, request or transaction to show it, against your own account or a local copy
- the commit or the site and app version you tested

You'll get a reply within 3 working days, and a fix or a plan within 30 days for anything serious. When it's
fixed, we'll credit you in the advisory if you'd like.

## In scope

- The API (`api.stokdapp.xyz`), the website (`www.stokdapp.xyz`) and the iOS and Android apps
- The contracts in `contracts/` as deployed on Base
- Anything in this repository that runs in production

Out of scope: denial-of-service by volume, findings that need a rooted or jailbroken phone or physical access to an
unlocked device, social engineering of the team, and bugs in third-party services (report those to the vendor;
tell us too if Stokd is exposed).

## Safe harbour

Research done in good faith, within this policy, against your own accounts and test funds, won't lead to legal
action from us. Stop and tell us as soon as you reach anyone else's data or money.

## What already protects accounts

So a report can focus on what gets past these:

- Wallets are self-custodial: the recovery phrase stays on the phone (keychain, this device only), and every money
  movement is signed there. The server can't move anyone's funds.
- Sessions: 15-minute access tokens, rotating 30-day refresh tokens with reuse detection, HttpOnly cookies on the
  website with a CSRF check, and sign-out of one device or all of them.
- Every sign-in and every change to account security is logged (Settings > Security) and alerted by push and email,
  with an anti-phishing code in every email and a one-tap Lock my account.
- Prices the server signs for contracts are checked against an independent reference, and swap calldata is decoded
  and checked before it is handed to a wallet.
- A nonce-based Content-Security-Policy on the website, with violation reports collected; rate limits on every
  route; secrets never logged; and dependencies held for a day before install, with audits and secret scans in CI.
