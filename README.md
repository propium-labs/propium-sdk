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

## API

| Export | What it does |
|---|---|
| `ELYSIUM_CHAIN_ID`, `POOL_MANAGER`, `FEED_URL`, `FEED_SIGNER`, `FEED_SIZES_USD`, `CAPS` | Deployment facts and the vault's hard caps |
| `VAULT`, `ROUTER`, `VAULT_DEPLOY_BLOCK`, `USDC`, `WHYPE` | The live vault, its router, its first block and the two tokens it holds |
| `PROP_TOKEN`, `PROP_DECIMALS`, `PROP_HYPE_POOL_ID` | The $PROP token on Elysium and its Uniswap v4 pool |
| `propiumVaultAbi` | Vault ABI (from propium-contracts v0.2.2) |
| `slippage`, `skew`, `quote`, `quoteFromFeed` | The vault's pricing in bigint |
| `fetchFeed`, `parseUpdate`, `ageSeconds` | Public signed feed |
| `encodeHookData`, `decodeHookData` | Swap `hookData`: `abi.encode(PriceUpdate, signature)` |
| `readVault` | Params, inventory, hedged, net delta, NAV per share, total assets, paused, hedge open. Once the vault holds HYPE, `totalAssets` and NAV revert while the stored price is older than `maxAge`: post a fresh one with `pushPrice` (args from `fetchFeed`) first |

Pricing: `out = mid × (1 ∓ (slippage(size) + fee + skew))`. Slippage is linear between the four sizes, flat below the
first and extrapolated past the last. Skew leans against the vault's inventory. The contract is the source of truth.

Related: [propium-contracts](https://github.com/propium-labs/propium-contracts) ·
[propium-feed](https://github.com/propium-labs/propium-feed) (verify feed signatures).

Releases: tags `vX.Y.Z` publish a GitHub release from [CHANGELOG.md](CHANGELOG.md). License: MIT.
