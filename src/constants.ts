// Fixed facts about the Propium deployment target. The vault address is added once the vault is deployed (in progress).
export const ELYSIUM_CHAIN_ID = 99901;
export const POOL_MANAGER = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1" as const; // Uniswap v4 PoolManager on Elysium
export const FEED_URL = "https://dapp.propium.app/api/feed";
export const FEED_SIGNER = "0x8c11043AEec8b33855aD6cd4e789C5de9F8B5c93" as const;
export const FEED_SIZES_USD = [1_000, 25_000, 100_000, 500_000] as const;

// Hard caps compiled into PropiumVault: the owner cannot set parameters above these.
export const CAPS = { maxFeeBps: 100, maxSkewBps: 200, maxAgeSeconds: 60, maxHedgeLimitBps: 300 } as const;
