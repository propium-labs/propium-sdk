// The vault's pricing, in bigint, line for line with PropiumVault.slippage() and quote().
// Use it to preview a swap off-chain; the contract is the source of truth.

export type Table = { sizeUsd: readonly bigint[]; slipBps: readonly (number | bigint)[] }; // slip in hundredths of a bp
export type QuoteParams = { feeBps: number; skewBps: number; maxInventory: bigint };
export type Decimals = { usdc: number; hype: number };

const SCALE = 1_000_000n; // hundredths of a bp per unit
const CAP = 999_999n;

/** Hedge slippage for `usd` whole dollars: flat below the first size, linear between sizes, extrapolated past the last. */
export function slippage(t: Table, usd: bigint): bigint {
	const s = t.sizeUsd, b = t.slipBps.map(BigInt);
	if (usd <= s[0]) return b[0];
	let i = 1;
	while (i < 3 && usd > s[i]) i++;
	return b[i - 1] + ((b[i] - b[i - 1]) * (usd - s[i - 1])) / (s[i] - s[i - 1]);
}

/** Inventory skew in hundredths of a bp, positive when the vault is long HYPE. Truncates toward zero like Solidity. */
export const skew = (p: QuoteParams, inventory: bigint) => (BigInt(p.skewBps) * 100n * inventory) / p.maxInventory;

/**
 * Exact-input quote. `sellHype` = trader sells HYPE for USDC. `mid` is USD per HYPE with 18 decimals.
 * Returns the output amount and the total cost (slip + fee ± skew) in hundredths of a bp.
 */
export function quote(args: { sellHype: boolean; amountIn: bigint; mid: bigint; table: Table; params: QuoteParams; inventory: bigint; decimals?: Decimals }) {
	const { sellHype, amountIn, mid, table, params, inventory } = args;
	const uu = 10n ** BigInt(args.decimals?.usdc ?? 6), hu = 10n ** BigInt(args.decimals?.hype ?? 18);
	const hypeToUsdc = (h: bigint) => (h * mid * uu) / (hu * 10n ** 18n);
	const usdcToHype = (u: bigint) => (u * hu * 10n ** 18n) / (mid * uu);
	const usd = (sellHype ? hypeToUsdc(amountIn) : amountIn) / uu;
	const slip = slippage(table, usd);
	const sk = skew(params, inventory);
	const c = slip + BigInt(params.feeBps) * 100n + (sellHype ? sk : -sk);
	let cost = c < 0n ? 0n : c;
	if (cost >= SCALE) cost = CAP;
	const out = sellHype ? (hypeToUsdc(amountIn) * (SCALE - cost)) / SCALE : usdcToHype((amountIn * SCALE) / (SCALE + cost));
	return { out, cost, slip, skew: sk };
}

/** Preview a swap from a feed update and the vault's current params and inventory (read them with readVault). */
export function quoteFromFeed(update: { mid: bigint } & Table, sellHype: boolean, amountIn: bigint, params: QuoteParams, inventory: bigint, decimals?: Decimals) {
	return quote({ sellHype, amountIn, mid: update.mid, table: update, params, inventory, decimals });
}

export type SwapRevert = "IsPaused" | "InsufficientLiquidity" | "InventoryCap" | "NetDeltaCap";

/**
 * Would the vault take this swap? The checks PropiumVault.beforeSwap() runs after quote(), in the same order.
 * `outputBalance` = the vault's balance of the output token, ERC-20 plus PoolManager claims.
 */
export function swapCheck(a: { sellHype: boolean; amountIn: bigint; out: bigint; paused: boolean; outputBalance: bigint; inventory: bigint; hedged: bigint; maxInventory: bigint; maxNetDelta: bigint }) {
	const abs = (x: bigint) => (x < 0n ? -x : x);
	const inventoryAfter = a.inventory + (a.sellHype ? a.amountIn : -a.out);
	const reason: SwapRevert | null = a.paused ? "IsPaused"
		: a.out === 0n || a.outputBalance < a.out ? "InsufficientLiquidity"
		: abs(inventoryAfter) > a.maxInventory ? "InventoryCap"
		: abs(inventoryAfter - a.hedged) > a.maxNetDelta ? "NetDeltaCap"
		: null;
	return { ok: reason === null, reason, inventoryAfter };
}
