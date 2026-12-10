// Live reads that need more than readContract: the whole vault in one eth_call, and its on-chain event history.
import { parseEventLogs, type Address, type PublicClient } from "viem";
import { propiumVaultAbi } from "./abi.ts";
import { VAULT, VAULT_DEPLOY_BLOCK } from "./constants.ts";
import type { FeedUpdate } from "./feed.ts";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const ONE_SHARE = 10n ** 12n; // share decimals = USDC decimals (6) + the vault's offset (6)

/**
 * Every value that describes the vault, read at one block in one eth_call. Nothing is sent.
 * With `feed` (from fetchFeed), pushPrice runs first inside the same call, so NAV reads never hit a stale price.
 * `sharePrice` = USDC units for one whole share, from ERC-4626 convertToAssets (use it rather than navPerShare(),
 * which returns 10**12 instead of 10**6 while the vault has no shares).
 */
export async function readVaultState(
	client: Pick<PublicClient, "multicall">,
	opts: { vault?: Address; feed?: { update: FeedUpdate; signature: `0x${string}` }; blockNumber?: bigint } = {},
) {
	const address = opts.vault ?? VAULT;
	const reads = ["params", "inventory", "hedged", "netDelta", "totalAssets", "totalSupply", "paused", "hedgeOpen", "owner", "pendingOwner", "signer", "keeper"] as const;
	const contracts = [
		...(opts.feed ? [{ address, abi: propiumVaultAbi, functionName: "pushPrice", args: [opts.feed.update, opts.feed.signature] }] : []),
		...reads.map((functionName) => ({ address, abi: propiumVaultAbi, functionName })),
		{ address, abi: propiumVaultAbi, functionName: "convertToAssets", args: [ONE_SHARE] },
	];
	const out = (await client.multicall({ multicallAddress: MULTICALL3, allowFailure: false, contracts, blockNumber: opts.blockNumber } as never)) as unknown[];
	const [params, inventory, hedged, netDelta, totalAssets, totalSupply, paused, hedgeOpen, owner, pendingOwner, signer, keeper, sharePrice] = out.slice(opts.feed ? 1 : 0);
	const [feeBps, skewBps, maxAge, maxInventory, maxNetDelta, hedgeThreshold, hedgeLimitBps] = params as [number, number, number, bigint, bigint, bigint, number];
	return {
		address,
		params: { feeBps, skewBps, maxAge, maxInventory, maxNetDelta, hedgeThreshold, hedgeLimitBps },
		inventory: inventory as bigint, // HYPE wei taken in by swaps (+) or paid out (-)
		hedged: hedged as bigint,
		netDelta: netDelta as bigint,
		totalAssets: totalAssets as bigint, // NAV in USDC units, both tokens at the fresh mid
		totalSupply: totalSupply as bigint, // shares, 12 decimals
		sharePrice: sharePrice as bigint, // USDC units per whole share
		paused: paused as boolean,
		hedgeOpen: hedgeOpen as boolean,
		owner: owner as Address,
		pendingOwner: pendingOwner as Address, // zero address when no transfer waits
		signer: signer as Address,
		keeper: keeper as Address, // zero address = skew-only, no hedging
	};
}

export type VaultEvent = { blockNumber: bigint; transactionHash: `0x${string}`; logIndex: number; eventName: string; args: Record<string, unknown> };

/**
 * Every event the vault emitted, oldest first: deposits, withdrawals, swaps (Quote, InventoryUpdated), prices,
 * hedge intents and fills, parameter, signer, keeper, pause and ownership changes.
 * Reads in windows of `step` blocks, because some RPCs return an empty list instead of an error for a wide range.
 */
export async function readVaultEvents(
	client: Pick<PublicClient, "getLogs" | "getBlockNumber">,
	opts: { vault?: Address; fromBlock?: bigint; toBlock?: bigint; step?: bigint } = {},
): Promise<VaultEvent[]> {
	const address = opts.vault ?? VAULT;
	const to = opts.toBlock ?? (await client.getBlockNumber());
	const step = opts.step ?? 500_000n;
	const events: VaultEvent[] = [];
	for (let from = opts.fromBlock ?? VAULT_DEPLOY_BLOCK; from <= to; from += step) {
		const end = from + step - 1n < to ? from + step - 1n : to;
		const logs = await client.getLogs({ address, fromBlock: from, toBlock: end } as never);
		for (const l of parseEventLogs({ abi: propiumVaultAbi, logs: logs as never, strict: false }) as never as VaultEvent[]) {
			events.push({ blockNumber: l.blockNumber, transactionHash: l.transactionHash, logIndex: l.logIndex, eventName: l.eventName, args: l.args });
		}
	}
	return events;
}
