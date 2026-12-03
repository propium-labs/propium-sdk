// Read a deployed vault's state in one call. Pass any viem PublicClient connected to Elysium.
import type { Address, PublicClient } from "viem";
import { propiumVaultAbi } from "./abi.ts";

type Reader = Pick<PublicClient, "readContract">;

export async function readVault(client: Reader, address: Address) {
	const read = <F extends "params" | "inventory" | "hedged" | "netDelta" | "navPerShare" | "totalAssets" | "paused" | "hedgeOpen">(functionName: F) =>
		client.readContract({ address, abi: propiumVaultAbi, functionName } as never) as Promise<unknown>;
	const [params, inventory, hedged, netDelta, navPerShare, totalAssets, paused, hedgeOpen] = await Promise.all([
		read("params"), read("inventory"), read("hedged"), read("netDelta"), read("navPerShare"), read("totalAssets"), read("paused"), read("hedgeOpen"),
	]);
	const [feeBps, skewBps, maxAge, maxInventory, maxNetDelta, hedgeThreshold, hedgeLimitBps] = params as [number, number, number, bigint, bigint, bigint, number];
	return {
		params: { feeBps, skewBps, maxAge, maxInventory, maxNetDelta, hedgeThreshold, hedgeLimitBps },
		inventory: inventory as bigint, // HYPE wei, + long
		hedged: hedged as bigint,
		netDelta: netDelta as bigint,
		navPerShare: navPerShare as bigint,
		totalAssets: totalAssets as bigint, // USDC units, both sides at the fresh mid
		paused: paused as boolean,
		hedgeOpen: hedgeOpen as boolean,
	};
}
