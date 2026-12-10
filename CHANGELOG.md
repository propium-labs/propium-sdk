# Changelog

A tag `vX.Y.Z` publishes a GitHub release with the notes below.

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
