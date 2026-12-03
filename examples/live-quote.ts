// Preview a swap from the live signed feed: node examples/live-quote.ts
// Vault params below are illustrative (the vault is not deployed yet, its real values are TBD).
import { ageSeconds, fetchFeed, quoteFromFeed } from "../src/index.ts";

const feed = await fetchFeed();
const params = { feeBps: 10, skewBps: 20, maxInventory: 5_000n * 10n ** 18n }; // illustrative
const q = quoteFromFeed(feed.update, false, 25_000n * 10n ** 6n, params, 0n);
console.log(`HYPE mid ${feed.midUsd} (signed ${ageSeconds(feed.update)}s ago by ${feed.signer})`);
console.log(`Buy with $25,000: ${(Number(q.out) / 1e18).toFixed(4)} HYPE, cost ${(Number(q.cost) / 100).toFixed(2)} bp (slip ${(Number(q.slip) / 100).toFixed(2)} bp + illustrative fee)`);
