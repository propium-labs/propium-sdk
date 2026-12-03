// Swap hookData for the vault's pool: abi.encode(PriceUpdate, bytes signature). Passing it refreshes the price in the same swap.
import { decodeAbiParameters, encodeAbiParameters, type Hex } from "viem";
import type { FeedUpdate } from "./feed.ts";

const PRICE_UPDATE = {
	type: "tuple",
	components: [
		{ name: "coreHeight", type: "uint64" },
		{ name: "timestamp", type: "uint64" },
		{ name: "mid", type: "uint128" },
		{ name: "sizeUsd", type: "uint64[4]" },
		{ name: "slipBps", type: "uint32[4]" },
	],
} as const;

export const encodeHookData = (update: FeedUpdate, signature: Hex): Hex => encodeAbiParameters([PRICE_UPDATE, { type: "bytes" }], [update, signature]);

export function decodeHookData(data: Hex): { update: FeedUpdate; signature: Hex } {
	const [u, signature] = decodeAbiParameters([PRICE_UPDATE, { type: "bytes" }], data);
	return { update: { ...u, sizeUsd: u.sizeUsd as FeedUpdate["sizeUsd"], slipBps: u.slipBps as FeedUpdate["slipBps"] }, signature };
}
