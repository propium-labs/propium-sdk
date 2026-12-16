// Live reads that need more than readContract: the whole vault in one eth_call, and its on-chain event history.
import { erc20Abi, parseAbi, parseEventLogs, type Address, type PublicClient } from "viem";
import { propiumVaultAbi } from "./abi.ts";
import { POOL_MANAGER, USDC, VAULT, VAULT_DEPLOY_BLOCK, WHYPE } from "./constants.ts";
import { fetchFeed, type Feed, type FeedUpdate } from "./feed.ts";
import { maxSwap, quoteFromFeed, swapCheck } from "./quote.ts";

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

export type VaultState = Awaited<ReturnType<typeof readVaultState>>;

const claimsAbi = parseAbi(["function balanceOf(address owner, uint256 id) view returns (uint256)"]); // PoolManager ERC-6909

/**
 * Quote a swap on the live vault three ways in one go: the SDK math, the contract's own quote() at the same fresh price,
 * and swapCheck() against the vault's balance, pause and caps. Reads only (eth_call); nothing is signed or sent.
 */
export async function quoteLive(client: Pick<PublicClient, "multicall">, opts: { sellHype: boolean; amountIn: bigint; feed?: Feed }) {
	const { sellHype, amountIn } = opts;
	const feed = opts.feed ?? (await fetchFeed(VAULT));
	const state = await readVaultState(client, { feed });
	const output = sellHype ? USDC : WHYPE;
	// pushPrice is permissionless; Multicall3 runs it before quote() in the same eth_call, so nothing is sent.
	const [, [out, cost], held, claims] = (await client.multicall({
		multicallAddress: MULTICALL3,
		allowFailure: false,
		contracts: [
			{ address: VAULT, abi: propiumVaultAbi, functionName: "pushPrice", args: [feed.update, feed.signature] },
			{ address: VAULT, abi: propiumVaultAbi, functionName: "quote", args: [sellHype, amountIn] },
			{ address: output, abi: erc20Abi, functionName: "balanceOf", args: [VAULT] },
			{ address: POOL_MANAGER, abi: claimsAbi, functionName: "balanceOf", args: [VAULT, BigInt(output)] },
		],
	} as never)) as [unknown, readonly [bigint, bigint], bigint, bigint];
	const sdk = quoteFromFeed(feed.update, sellHype, amountIn, state.params, state.inventory);
	const outputBalance = held + claims;
	const check = swapCheck({ sellHype, amountIn, out, paused: state.paused, outputBalance, inventory: state.inventory, hedged: state.hedged, maxInventory: state.params.maxInventory, maxNetDelta: state.params.maxNetDelta });
	return { sellHype, amountIn, feed, state, sdk, contract: { out, cost }, outputBalance, check };
}
export type QuoteLive = Awaited<ReturnType<typeof quoteLive>>;

/** The HYPE behind one depositor's shares: what redeemProRata would pay out in HYPE now. Wei. */
export async function readDepositorHype(client: Pick<PublicClient, "multicall">, owner: Address) {
	const [shares, supply, hype, claims] = (await client.multicall({
		multicallAddress: MULTICALL3,
		allowFailure: false,
		contracts: [
			{ address: VAULT, abi: propiumVaultAbi, functionName: "balanceOf", args: [owner] },
			{ address: VAULT, abi: propiumVaultAbi, functionName: "totalSupply" },
			{ address: WHYPE, abi: erc20Abi, functionName: "balanceOf", args: [VAULT] },
			{ address: POOL_MANAGER, abi: claimsAbi, functionName: "balanceOf", args: [VAULT, BigInt(WHYPE)] },
		],
	} as never)) as unknown as [bigint, bigint, bigint, bigint];
	return supply === 0n ? 0n : ((hype + claims) * shares) / supply;
}

/** The largest buy and sell the live vault takes now, from one fresh price, its balances and its caps. Reads only. */
export async function readSwapLimits(client: Pick<PublicClient, "multicall">, opts: { feed?: Feed } = {}) {
	const feed = opts.feed ?? (await fetchFeed(VAULT));
	const [state, [usdc, usdcClaims, hype, hypeClaims]] = await Promise.all([
		readVaultState(client, { feed }),
		client.multicall({
			multicallAddress: MULTICALL3,
			allowFailure: false,
			contracts: [USDC, WHYPE].flatMap((t) => [
				{ address: t, abi: erc20Abi, functionName: "balanceOf", args: [VAULT] },
				{ address: POOL_MANAGER, abi: claimsAbi, functionName: "balanceOf", args: [VAULT, BigInt(t)] },
			]),
		} as never) as unknown as Promise<[bigint, bigint, bigint, bigint]>,
	]);
	const usdcBalance = usdc + usdcClaims, hypeBalance = hype + hypeClaims;
	const side = (sellHype: boolean) => maxSwap({ ...state, sellHype, update: feed.update, usdcBalance, hypeBalance });
	return { feed, state, usdcBalance, hypeBalance, buy: side(false), sell: side(true) };
}
export type SwapLimits = Awaited<ReturnType<typeof readSwapLimits>>;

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
