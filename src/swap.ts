// Unsigned swap transactions for PropiumRouter. Nothing here signs or sends: hand them to your own wallet.
import { encodeFunctionData, erc20Abi } from "viem";
import { propiumRouterAbi } from "./abi.ts";
import { CAPS, ELYSIUM_CHAIN_ID, ROUTER, USDC, WHYPE } from "./constants.ts";
import type { QuoteLive } from "./live.ts";

/**
 * The two transactions of one swap, from a fresh quoteLive(): approve the exact input, then swap with a minimum output.
 * The signed price travels in the swap, and the vault rejects it once it is older than maxAge (60 s at launch):
 * quote and build again if the wallet takes longer. Throws when swapCheck says the vault would refuse the swap.
 */
export function buildSwap(q: Pick<QuoteLive, "sellHype" | "amountIn" | "feed" | "contract" | "check">, opts: { slippageBps?: number; deadline?: bigint } = {}) {
	const slippageBps = opts.slippageBps ?? 50;
	if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > 1000) throw new Error("slippageBps must be a whole number from 0 to 1000");
	if (!q.check.ok) throw new Error(`the vault would refuse this swap: ${q.check.reason}`);
	const minOut = (q.contract.out * BigInt(10_000 - slippageBps)) / 10_000n;
	const deadline = opts.deadline ?? q.feed.update.timestamp + BigInt(CAPS.maxAgeSeconds);
	const tx = (to: `0x${string}`, data: `0x${string}`) => ({ chainId: ELYSIUM_CHAIN_ID, to, data, value: 0n });
	return {
		minOut,
		deadline,
		approve: tx(q.sellHype ? WHYPE : USDC, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [ROUTER, q.amountIn] })),
		swap: tx(ROUTER, encodeFunctionData({ abi: propiumRouterAbi, functionName: "swap", args: [q.sellHype, q.amountIn, minOut, deadline, q.feed.hookData] })),
	};
}
