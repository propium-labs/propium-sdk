# propium-sdk

TypeScript SDK for the [Propium](https://propium.app) vault on Elysium (chain 99901): pricing that matches the contract,
the signed price feed client, swap `hookData`, vault reads and the ABI.

```sh
pnpm add github:propium-labs/propium-sdk
```

| | Status |
|---|---|
| Signed price feed (`https://dapp.propium.app/api/feed`) | Live |
| Quote math (`slippage`, `skew`, `quote`) | Matches `PropiumVault`, tested against the contract's expected values |
| MCP server for AI agents (`bin/mcp.ts`) | Live, read-only: vault state, quotes with a swap check, limits, hedge plan, funding carry, events, $PROP check. Agent swaps: In progress |
| Hedge bot for your own HYPE (`bin/hedge.ts`) | Paper mode live. `--live` is new and no real order has filled through it: start with `--testnet` |
| Vault | Live on Elysium: `VAULT` = `0x21A1D8904b760c49812C6fB6bf7a8d3941f66888`, `ROUTER` = `0x991FCdC6c27342F7946cE3a769dD87b132F99AF9`. Unaudited, skew-only, small caps |

## Preview a swap from the live feed

```ts
import { fetchFeed, quoteFromFeed } from "propium-sdk";

const feed = await fetchFeed();                // HYPE mid + hedge slippage at $1k / $25k / $100k / $500k, signed
const params = { feeBps: 10, skewBps: 20, maxInventory: 100n * 10n ** 18n }; // the live vault's launch parameters
const q = quoteFromFeed(feed.update, false, 25_000n * 10n ** 6n, params, 0n); // buy HYPE with 25,000 USDC
q.out;  // HYPE wei
q.cost; // slip + fee ± skew, hundredths of a bp
```

`node examples/live-quote.ts` runs this against the live vault and feed, then checks the result against the contract's own `quote()` in one `eth_call` (no transaction).

## Build a swap for your own wallet

```ts
import { createPublicClient, http } from "viem";
import { buildSwap, quoteLive } from "propium-sdk";

const client = createPublicClient({ transport: http("https://rpc.elysium.kinetiq.xyz") });
const q = await quoteLive(client, { sellHype: false, amountIn: 1_000n * 10n ** 6n }); // buy HYPE with 1,000 USDC
const { approve, swap, minOut } = buildSwap(q, { slippageBps: 50 });                  // throws if the vault would refuse it
// Send `approve`, then `swap`, from your wallet: each is { chainId, to, data, value }.
```

The SDK does not sign or send. The signed price in `swap` is valid for 60 seconds: quote and build again if you need longer.
A swap needs liquidity in the vault: `pnpm propium limits` shows the largest one it takes now.

## Command line

Read-only: it never asks for a key and never sends a transaction.

```sh
git clone https://github.com/propium-labs/propium-sdk && cd propium-sdk && pnpm install
pnpm propium vault            # NAV, share price, inventory, limits vs caps, owner, feed signer, HYPE mid
pnpm propium events           # every event the vault emitted since its deploy block
pnpm propium quote 1000 buy   # SDK preview vs the contract's own quote(), then a swap check (balance, pause, caps)
pnpm propium quote 10 sell
pnpm propium limits           # largest buy and sell the vault takes now, what stops a larger one, cost at five sizes
pnpm propium token            # $PROP on-chain: supply, owner, EIP-1167 clone target, admin functions, burned
```

Set `ELYSIUM_RPC_URL` or pass `--rpc URL` to use your own RPC. The default is the public Elysium RPC.

## Hedge bot

The vault runs skew-only: it does not hedge. A depositor holds a part of the vault's HYPE, and that part changes with each swap. `bin/hedge.ts` reads it and keeps a HYPE short of the same size on **your own** HyperCore account.

```sh
pnpm hedge plan --hype 100              # short size, cost to open, funding now
pnpm hedge replay --hype 100 --days 30  # what the hedge would have done: HyperCore hourly closes and funding
pnpm hedge carry --hype 100 --days 90   # funding the short collected: dollars, rate a year, hours and days paid
pnpm hedge run <your address>           # paper mode: real prices, pretend fills, no key
```

- Paper mode is the default. It fills against the live HyperCore book and holds no key.
- The bot trades only when the short is more than `--band` (5%) away from its target. Each order is IOC with a price limit `--slip` (50 bp) from mid. Orders that shrink the short are reduce-only.
- If a read fails, the bot does not trade in that pass.
- It stops with an error if your account already has a long HYPE position. Use an account with no other HYPE perp: the bot treats any short there as its own.

### Funding carry

When funding is positive, longs pay shorts every hour, so the hedge collects it. `carry` adds up what a short of your size got from HyperCore funding history. Past rates only: funding changes every hour and can turn negative.

### Bull mode (`--floor`)

`--floor P` keeps you long above P and hedges under it: no short while HYPE is at or above P, the short opens under P and closes 1% above it. Test a floor with `replay --floor P` before you use it. Each open and close costs a taker fee, and a price that crosses the floor many times closes the short higher than it opened it. In some past windows a floor lost more than no hedge.

Real orders need `--live`, a cap and two variables. Make an API agent on HyperCore and use the agent's key: an agent can trade but cannot withdraw. The bot refuses the account's own key.

```sh
HEDGE_ACCOUNT=0x… HEDGE_KEY=0x… pnpm hedge run <your address> --live --max 50 --testnet
```

Risks: a short needs USDC margin and can be liquidated when HYPE rises. Funding can turn negative. The hedge does not cover USDC, vault or contract risk. When you stop the bot, the short stays open.

## For AI agents (MCP)

`bin/mcp.ts` is an MCP server on stdio with seven read-only tools. No tool asks for a key, signs or sends a transaction.

| Tool | What the agent gets |
|---|---|
| `vault_state` | The live vault at one block: NAV, shares, inventory and net delta vs caps, fee, skew, max price age, hedging, paused, owner, feed signer, HYPE mid |
| `quote` | `side` buy or sell, `amount` in whole tokens: the SDK preview, the contract's own `quote()` at the same fresh price, and whether the swap fits the vault |
| `swap_limits` | The largest buy and sell the vault takes now, what stops a larger one, and the cost in bp at $100 to $5,000 |
| `hedge_plan` | The HYPE short that offsets a depositor's HYPE (or any amount): size, price limit, cost to open and funding. Optional `floor` for bull mode. It places no order |
| `funding_carry` | Funding a HYPE short of a given size collected over the past 1 to 180 days: dollars, rate a year, share of hours and days paid, best and worst day |
| `vault_events` | Every vault event since the deploy block, decoded |
| `prop_token` | $PROP on-chain: supply, owner, whether its code is a fixed EIP-1167 clone, admin functions in the bytecode, amount at the burn address |

From the clone:

```sh
claude --mcp-config examples/mcp.json                       # Claude Code
codex mcp add propium -- node "$PWD/bin/mcp.ts"             # Codex
```

Any other MCP client: command `node`, args `["/path/to/propium-sdk/bin/mcp.ts"]`. Set `ELYSIUM_RPC_URL` to use your own RPC.
Agent swaps and deposits: In progress.

## API

| Export | What it does |
|---|---|
| `ELYSIUM_CHAIN_ID`, `POOL_MANAGER`, `FEED_URL`, `FEED_SIGNER`, `FEED_SIZES_USD`, `CAPS` | Deployment facts and the vault's hard caps |
| `VAULT`, `ROUTER`, `VAULT_DEPLOY_BLOCK`, `USDC`, `WHYPE` | The live vault, its router, its first block and the two tokens it holds |
| `PROP_TOKEN`, `PROP_DECIMALS`, `PROP_HYPE_POOL_ID` | The $PROP token on Elysium and its Uniswap v4 pool |
| `propiumVaultAbi`, `propiumRouterAbi` | Vault ABI (from propium-contracts v0.2.2) and router ABI (v0.3.0) |
| `buildSwap` | Unsigned approve and swap transactions from a `quoteLive` result, with minimum output and deadline |
| `readSwapLimits`, `maxSwap` | The largest swap each way and the check that stops a larger one, from live reads or from your own numbers |
| `slippage`, `skew`, `quote`, `quoteFromFeed` | The vault's pricing in bigint |
| `fetchFeed`, `parseUpdate`, `ageSeconds` | Public signed feed |
| `encodeHookData`, `decodeHookData` | Swap `hookData`: `abi.encode(PriceUpdate, signature)` |
| `readVaultState` | The whole vault at one block in one `eth_call`: params, inventory, net delta, NAV, shares, share price, paused, owner, pending owner, feed signer, keeper. Pass a feed update and `pushPrice` runs first in the same call, so NAV never hits a stale price |
| `readVaultEvents` | Every vault event since the deploy block, decoded, oldest first. Reads in 500k-block windows because some RPCs return an empty list for a wide range |
| `quoteLive`, `swapCheck` | SDK quote, the contract's `quote()` and the checks `beforeSwap` runs after it (pause, output balance, inventory cap, net delta cap), from live reads |
| `readPropToken`, `cloneTarget`, `adminFunctions` | $PROP facts read on-chain. `adminFunctions` is a selector scan of the bytecode, not a source review |
| `short`, `units`, `parseAmount`, `vaultRows`, `quoteLines`, `limitLines`, `tokenRows`, `eventLine`, `describe` | The text views the CLI and the MCP server print |
| `readVault` | Params, inventory, hedged, net delta, NAV per share, total assets, paused, hedge open. Once the vault holds HYPE, `totalAssets` and NAV revert while the stored price is older than `maxAge`: post a fresh one with `pushPrice` (args from `fetchFeed`) first |

Share price: use `readVaultState().sharePrice` (ERC-4626 `convertToAssets`). The vault's `navPerShare()` returns 10^12 instead of 10^6 while there are no shares; it is a display function only and is not used for deposits or withdrawals.

Pricing: `out = mid × (1 ∓ (slippage(size) + fee + skew))`. Slippage is linear between the four sizes, flat below the
first and extrapolated past the last. Skew leans against the vault's inventory. The contract is the source of truth.

Related: [propium-contracts](https://github.com/propium-labs/propium-contracts) ·
[propium-feed](https://github.com/propium-labs/propium-feed) (verify feed signatures).

Releases: tags `vX.Y.Z` publish a GitHub release from [CHANGELOG.md](CHANGELOG.md). License: MIT.
