// Fixed facts about the Propium deployment target. The vault address is added once the vault is deployed (in progress).
export const ELYSIUM_CHAIN_ID = 99901;
export const POOL_MANAGER = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1" as const; // Uniswap v4 PoolManager on Elysium
export const FEED_URL = "https://dapp.propium.app/api/feed";
export const FEED_SIGNER = "0x8c11043AEec8b33855aD6cd4e789C5de9F8B5c93" as const;
export const FEED_SIZES_USD = [1_000, 25_000, 100_000, 500_000] as const;

// Hard caps compiled into PropiumVault: the owner cannot set parameters above these.
export const CAPS = { maxFeeBps: 100, maxSkewBps: 200, maxAgeSeconds: 60, maxHedgeLimitBps: 300 } as const;

// $PROP token (Montra Markets launch, 2026-12-03). Separate from the vault: no owner, no mint, pause or blacklist.
export const PROP_TOKEN = "0x1303418485dD9d4B794c34083C3BcCe38469CdDd" as const;
export const PROP_DECIMALS = 18;
export const PROP_HYPE_POOL_ID = "0x3dbf6ae981b019bde8a1886001d7793223916c38df98e57b5bf156bddda5e093" as const; // Uniswap v4 pool id
