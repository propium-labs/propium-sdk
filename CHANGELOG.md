# Changelog

A tag `vX.Y.Z` publishes a GitHub release with the notes below.

## v0.1.0

- Constants: Elysium chain id 99901, Uniswap v4 PoolManager, feed URL and signer, feed sizes, the vault's hard caps.
- `propiumVaultAbi`: the vault ABI from propium-contracts v0.2.2 as a typed const.
- `slippage`, `skew`, `quote`: bigint pricing that matches `PropiumVault.slippage()` and `quote()`, tested against the contract's own expected values.
