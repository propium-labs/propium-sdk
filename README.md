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
| Vault address | In progress (deployment pending), so `readVault` has nothing to read yet |

## Preview a swap from the live feed

```ts
import { fetchFeed, quoteFromFeed } from "propium-sdk";

const feed = await fetchFeed();                // HYPE mid + hedge slippage at $1k / $25k / $100k / $500k, signed
const params = { feeBps: 10, skewBps: 20, maxInventory: 5_000n * 10n ** 18n }; // illustrative until deployment
const q = quoteFromFeed(feed.update, false, 25_000n * 10n ** 6n, params, 0n); // buy HYPE with 25,000 USDC
q.out;  // HYPE wei
q.cost; // slip + fee ± skew, hundredths of a bp
```

`node examples/live-quote.ts` runs this against the live feed.

## API

| Export | What it does |
|---|---|
| `ELYSIUM_CHAIN_ID`, `POOL_MANAGER`, `FEED_URL`, `FEED_SIGNER`, `FEED_SIZES_USD`, `CAPS` | Deployment facts and the vault's hard caps |
| `PROP_TOKEN`, `PROP_DECIMALS`, `PROP_HYPE_POOL_ID` | The $PROP token on Elysium and its Uniswap v4 pool |
| `propiumVaultAbi` | Vault ABI (from propium-contracts v0.2.2) |
| `slippage`, `skew`, `quote`, `quoteFromFeed` | The vault's pricing in bigint |
| `fetchFeed`, `parseUpdate`, `ageSeconds` | Public signed feed |
| `encodeHookData`, `decodeHookData` | Swap `hookData`: `abi.encode(PriceUpdate, signature)` |
| `readVault` | Params, inventory, hedged, net delta, NAV per share, total assets, paused, hedge open |

Pricing: `out = mid × (1 ∓ (slippage(size) + fee + skew))`. Slippage is linear between the four sizes, flat below the
first and extrapolated past the last. Skew leans against the vault's inventory. The contract is the source of truth.

Related: [propium-contracts](https://github.com/propium-labs/propium-contracts) ·
[propium-feed](https://github.com/propium-labs/propium-feed) (verify feed signatures).

Releases: tags `vX.Y.Z` publish a GitHub release from [CHANGELOG.md](CHANGELOG.md). License: MIT.
