# Changelog

A tag `vX.Y.Z` publishes a GitHub release with the notes below.

## v0.9.0

- `pnpm hedge carry` and the MCP tool `funding_carry`: the funding a HYPE short of your size collected over the past 1 to 180 days, from HyperCore funding history. The MCP server has seven read-only tools.
- Bull mode, `--floor P` on `run`, `plan` and `replay` and `floor` on `hedge_plan`: no short while HYPE is at or above P. The short opens under P and closes 1% above it. `replay --floor` prints it next to no hedge and a full hedge, with the count of opens and closes.
- `replayHedge` takes a floor and returns `switches` and `hoursHedged`. `fundingCarry` and `floorArmed` are exported.

## v0.8.0

- Hedge bot (`pnpm hedge run <address>`): reads the HYPE behind a depositor's vault shares and keeps a matching HYPE short on the depositor's own HyperCore account. Paper mode is the default: live book, pretend fills, no key. `--live` signs orders with an API agent key and needs a cap (`--max`). No real order has filled through `--live`: start with `--testnet`.
- `pnpm hedge replay`: what that hedge would have done over the past 1 to 180 days, from HyperCore hourly closes and funding, with taker fees.
- `pnpm hedge plan` and the MCP tool `hedge_plan`: the short to open, its cost on the live book and funding at the current rate. The MCP server stays read-only.
- `planHedge`, `replayHedge`, `walkBook`, `limitPx`, `readDepositorHype`, `readHypePerp`, `readHypePosition` and `readHypeHours` are exported.
- New dependency: `@nktkas/hyperliquid` 0.33.3.
- Checked on a local fork of Elysium mainnet with a funded vault: after a buy and a sell on the vault, the paper short followed the depositor's HYPE within one check.

## v0.7.0

- `buildSwap`: the two unsigned transactions of a swap (approve the exact input, then `PropiumRouter.swap` with a minimum output, a deadline and the signed price). It refuses a swap that the vault would revert. The SDK does not sign or send.
- `maxSwap` and `readSwapLimits`: the largest buy and sell the vault takes now, and the check that stops a larger one (pause, balance, inventory cap, net delta cap).
- `propium limits` and the MCP tool `swap_limits`: those limits, plus the cost in bp at $100 to $5,000 for both sides. The MCP server stays read-only.
- `propiumRouterAbi` is exported.
- Checked on a local fork of Elysium mainnet with a funded vault: the largest sell and the largest buy each paid the contract's quote to the last unit, and one unit more reverted.

## v0.6.0

- `propium-mcp` (`node bin/mcp.ts`): an MCP server on stdio for AI agents, with four read-only tools: `vault_state`, `quote`, `vault_events`, `prop_token`. No tool signs or sends a transaction. `examples/mcp.json` for Claude Code.
- `propium token`: $PROP read on-chain: supply, decimals, owner (none: `owner()` reverts), the EIP-1167 clone target, admin functions found in the implementation bytecode (none of mint, pause, blacklist, fee, upgrade, ownership), and the amount at the burn address.
- `propium quote` adds a swap check: the vault's balance of the output token and the checks `beforeSwap` runs after `quote()` (pause, liquidity, inventory cap, net delta cap). Before, a quote past the inventory cap or above the vault's balance looked like a swap that would go through.
- `quoteLive`, `swapCheck`, `readPropToken`, `cloneTarget`, `adminFunctions` and the text views (`src/format.ts`) are exported.

## v0.5.0

- `propium` command line (`pnpm propium <vault|events|quote>`), read-only: the vault's state, its full event history and a quote check against the contract.
- `readVaultState`: the whole vault at one block in one `eth_call`, with an optional `pushPrice` first so NAV reads never hit a stale price. Adds share price (ERC-4626 `convertToAssets`), total shares, owner, pending owner, feed signer and keeper to what `readVault` returns.
- `readVaultEvents`: every vault event since the deploy block, decoded. Reads in 500k-block windows, because the public Elysium RPC returns an empty list for a wider range.
- `examples/live-quote.ts` reads the live vault and checks the SDK quote against the contract's `quote()`.
- README notes that `navPerShare()` returns 10^12 instead of 10^6 while the vault has no shares. Use `sharePrice`.

## v0.4.0

- `VAULT`, `ROUTER`, `VAULT_DEPLOY_BLOCK`: the live PropiumVault and PropiumRouter on Elysium (deployed 2026-12-07, source exact match on Sourcify).
- `USDC`, `WHYPE`: the canonical Elysium tokens the vault holds.
- README: live status, launch parameters in the quote example, and the stale-price note for `readVault`.

## v0.3.1

- `PROP_TOKEN`, `PROP_DECIMALS`, `PROP_HYPE_POOL_ID`: the $PROP token launched on Montra Markets and its pool.
- Test that every published address is checksummed.

## v0.3.0

- `readVault`: params, inventory, hedged, net delta, NAV per share, total assets, paused and hedge state from any viem client.
- `examples/live-quote.ts`: preview a swap from the live feed.
- README with usage and the API table.

## v0.2.0

- `fetchFeed`, `parseUpdate`, `ageSeconds`: read the public signed price feed, optionally signed for a given vault.
- `encodeHookData`, `decodeHookData`: the swap `hookData` that carries a fresh price into the swap.
- `quoteFromFeed`: preview a swap from a feed update.

## v0.1.0

- Constants: Elysium chain id 99901, Uniswap v4 PoolManager, feed URL and signer, feed sizes, the vault's hard caps.
- `propiumVaultAbi`: the vault ABI from propium-contracts v0.2.2 as a typed const.
- `slippage`, `skew`, `quote`: bigint pricing that matches `PropiumVault.slippage()` and `quote()`, tested against the contract's own expected values.
