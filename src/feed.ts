// Client for the public signed price feed. The vault verifies the signature itself; check it off-chain with propium-feed.
import type { Address, Hex } from "viem";
import { FEED_URL } from "./constants.ts";

export type FeedUpdate = {
	coreHeight: bigint;
	timestamp: bigint;
	mid: bigint; // USD per HYPE, 18 decimals
	sizeUsd: readonly [bigint, bigint, bigint, bigint];
	slipBps: readonly [number, number, number, number]; // hundredths of a bp
};
export type Feed = { signer: Address; signature: Hex; hookData: Hex; update: FeedUpdate; midUsd: number };

/** Fetch a fresh update signed for `vault`. `hookData` goes straight into a swap on the vault's pool. */
export async function fetchFeed(vault?: string, url = FEED_URL): Promise<Feed> {
	const r = await fetch(vault ? `${url}?vault=${vault}` : url, { signal: AbortSignal.timeout(8000) });
	if (!r.ok) throw new Error(`feed ${r.status}`);
	const j = await r.json();
	return { signer: j.signer, signature: j.signature, hookData: j.hookData, midUsd: j.midUsd, update: parseUpdate(j.update) };
}

export function parseUpdate(u: { coreHeight: string; timestamp: string; mid: string; sizeUsd: number[]; slipBps: number[] }): FeedUpdate {
	if (u.sizeUsd.length !== 4 || u.slipBps.length !== 4) throw new Error("feed: expected 4 sizes");
	return {
		coreHeight: BigInt(u.coreHeight),
		timestamp: BigInt(u.timestamp),
		mid: BigInt(u.mid),
		sizeUsd: u.sizeUsd.map(BigInt) as unknown as FeedUpdate["sizeUsd"],
		slipBps: u.slipBps as unknown as FeedUpdate["slipBps"],
	};
}

/** Seconds since the update was signed. The vault stops quoting past its maxAge (at most 60 s). */
export const ageSeconds = (u: FeedUpdate, now = Date.now()) => Math.floor(now / 1000) - Number(u.timestamp);
