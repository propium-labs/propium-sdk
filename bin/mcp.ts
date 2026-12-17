#!/usr/bin/env node
// propium-mcp: an MCP server on stdio that lets AI agents read the live Propium vault on Elysium.
// Read-only: no tool asks for a key, signs or sends a transaction. Logs go to stderr; stdout carries only JSON-RPC.
import { createInterface } from "node:readline";
import { createPublicClient, formatUnits, http, isAddress } from "viem";
import { VAULT, VAULT_DEPLOY_BLOCK, carryLines, eventLine, fundingCarry, fetchFeed, hedgeLines, hypercoreInfo, limitLines, parseAmount, quoteLines, quoteLive, readDepositorHype, readHypeHours, readHypePerp, readPropToken, readSwapLimits, readVaultEvents, readVaultState, rows, tokenRows, vaultRows } from "../src/index.ts";

const VERSION = "0.9.0";
const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const INSTRUCTIONS = `Propium is a PropAMM vault on Elysium (chain 99901): an ERC-4626 vault and Uniswap v4 hook that prices each swap at the HyperCore mid plus hedge slippage, fee and inventory skew.
These tools read the live vault, quote swaps against the contract's own quote(), and check the $PROP token on-chain. All reads go to Elysium over RPC (eth_call); nothing is signed or sent.
hedge_plan also reads the HYPE perp market from HyperCore. Agent swaps are in progress: no tool here can swap, deposit or place an order. A failed read says so; never fill in a value for it. The vault is unaudited. Not financial advice.`;

const client = createPublicClient({ transport: http(process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz") });
const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const noInput = { type: "object", properties: {}, additionalProperties: false };
type Args = Record<string, unknown>;

export const TOOLS: { name: string; title: string; description: string; inputSchema: object; run: (a: Args) => Promise<string> }[] = [
	{
		name: "vault_state",
		title: "Propium vault state",
		description: "The live vault at one block: NAV, shares, share price, HYPE inventory and net delta against their caps, fee, skew, max price age, hedging mode, paused, owner, feed signer and HYPE mid.",
		inputSchema: noInput,
		run: async () => {
			const [blockNumber, feed] = await Promise.all([client.getBlockNumber(), fetchFeed(VAULT)]);
			return rows(vaultRows(await readVaultState(client, { feed, blockNumber }), feed, blockNumber));
		},
	},
	{
		name: "quote",
		title: "Quote a swap on the vault",
		description: 'Quote an exact-input swap: side "buy" spends `amount` USDC on HYPE, side "sell" sells `amount` HYPE for USDC. Returns the SDK preview, the contract\'s own quote() at the same fresh signed price, and whether the swap fits the vault (balance, pause, inventory and net delta caps). Quote only: it does not swap.',
		inputSchema: {
			type: "object",
			properties: {
				side: { type: "string", enum: ["buy", "sell"], description: "buy = USDC in, HYPE out. sell = HYPE in, USDC out." },
				amount: { type: "string", pattern: "^[0-9]+(\\.[0-9]+)?$", description: "Input amount in whole tokens, for example \"1000\" or \"2.5\"." },
			},
			required: ["side", "amount"],
			additionalProperties: false,
		},
		run: async ({ side, amount }) => {
			if (side !== "buy" && side !== "sell") throw new Error('side must be "buy" or "sell"');
			const sellHype = side === "sell";
			const amountIn = parseAmount(String(amount), sellHype ? 18 : 6);
			if (amountIn === 0n) throw new Error("amount must be more than 0");
			return quoteLines(await quoteLive(client, { sellHype, amountIn }), String(amount));
		},
	},
	{
		name: "swap_limits",
		title: "Largest swap the vault takes",
		description: "The largest buy and the largest sell the vault takes now, which check stops a larger one (balance, pause, inventory cap, net delta cap), and the cost in basis points at $100 to $5,000 for both sides. Use it before `quote` to pick a size. It does not swap.",
		inputSchema: noInput,
		run: async () => limitLines(await readSwapLimits(client)),
	},
	{
		name: "hedge_plan",
		title: "Size a HYPE hedge",
		description: "The HyperCore HYPE short that offsets a holder's HYPE: pass `owner` (a vault depositor's address, the tool reads the HYPE behind their shares) or `hype` (an amount). Optional `floor` (bull mode): no short while HYPE is at or above that price. Returns the short size, price limit, cost to open from the live book and funding at the current rate. Plan only: it places no order. The vault itself runs skew-only and does not hedge.",
		inputSchema: {
			type: "object",
			properties: {
				owner: { type: "string", pattern: "^0x[0-9a-fA-F]{40}$", description: "Address that holds vault shares." },
				hype: { type: "string", pattern: "^[0-9]+(\\.[0-9]+)?$", description: "HYPE amount to hedge, for example \"100\"." },
				floor: { type: "number", exclusiveMinimum: 0, description: "Bull mode: hedge only while HYPE trades under this price." },
			},
			additionalProperties: false,
		},
		run: async ({ owner, hype, floor }) => {
			if ((owner === undefined) === (hype === undefined)) throw new Error("pass owner or hype, one of them");
			if (owner !== undefined && !isAddress(String(owner))) throw new Error("owner is not a valid address, check the checksum");
			const exposure = owner === undefined ? parseAmount(String(hype), 18) : await readDepositorHype(client, owner as `0x${string}`);
			return hedgeLines(await readHypePerp(hypercoreInfo()), +formatUnits(exposure, 18), 1, floor === undefined ? undefined : Number(floor));
		},
	},
	{
		name: "funding_carry",
		title: "HYPE short funding carry",
		description: "Funding a HyperCore HYPE short of `hype` HYPE collected over the past `days` (1 to 180): dollars, rate a year, share of hours and days paid, best and worst day. From HyperCore funding history. Past data only, not a forecast; it places no order.",
		inputSchema: {
			type: "object",
			properties: {
				hype: { type: "string", pattern: "^[0-9]+(\\.[0-9]+)?$", description: "HYPE short size, for example \"100\"." },
				days: { type: "integer", minimum: 1, maximum: 180, description: "Days to look back (default 30)." },
			},
			required: ["hype"],
			additionalProperties: false,
		},
		run: async ({ hype, days = 30 }) => {
			const size = +formatUnits(parseAmount(String(hype), 18), 18), d = Number(days);
			if (!(Number.isInteger(d) && d >= 1 && d <= 180)) throw new Error("days must be a whole number from 1 to 180");
			return carryLines(fundingCarry(await readHypeHours(hypercoreInfo(), d), size), size, d);
		},
	},
	{
		name: "vault_events",
		title: "Propium vault events",
		description: `Every event the vault emitted, oldest first: deposits, withdrawals, swaps, prices, hedges, parameter, pause and ownership changes. fromBlock defaults to the deploy block ${VAULT_DEPLOY_BLOCK}.`,
		inputSchema: { type: "object", properties: { fromBlock: { type: "integer", minimum: Number(VAULT_DEPLOY_BLOCK), description: "First block to read." } }, additionalProperties: false },
		run: async ({ fromBlock }) => {
			if (fromBlock !== undefined && (!Number.isSafeInteger(fromBlock) || (fromBlock as number) < Number(VAULT_DEPLOY_BLOCK))) throw new Error(`fromBlock must be an integer ≥ ${VAULT_DEPLOY_BLOCK}`);
			const list = await readVaultEvents(client, { fromBlock: fromBlock === undefined ? undefined : BigInt(fromBlock as number) });
			return [...list.map(eventLine), `${list.length} events`].join("\n");
		},
	},
	{
		name: "prop_token",
		title: "Check $PROP on-chain",
		description: "Read the $PROP token on Elysium: name, supply, decimals, owner (if any), whether its code is a fixed EIP-1167 clone, which admin functions (mint, pause, blacklist, fee, upgrade, ownership) its bytecode has, and how much sits at the burn address.",
		inputSchema: noInput,
		run: async () => rows(tokenRows(await readPropToken(client))),
	},
];

type Msg = { jsonrpc: "2.0"; id?: number | string | null; method?: string; params?: Args };
const send = (m: object) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);

async function handle(m: Msg) {
	const { id, method, params = {} } = m;
	if (id === undefined) return; // a notification (initialized, cancelled): no reply
	if (method === "initialize") {
		const asked = String(params.protocolVersion);
		return send({ id, result: { protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0], capabilities: { tools: {} }, serverInfo: { name: "propium-mcp", title: "Propium", version: VERSION }, instructions: INSTRUCTIONS } });
	}
	if (method === "ping") return send({ id, result: {} });
	if (method === "tools/list") return send({ id, result: { tools: TOOLS.map(({ run: _, ...t }) => ({ ...t, annotations: { title: t.title, ...READ } })) } });
	if (method === "tools/call") {
		const tool = TOOLS.find((t) => t.name === params.name);
		if (!tool) return send({ id, error: { code: -32602, message: `unknown tool: ${params.name}` } });
		try {
			return send({ id, result: { content: [{ type: "text", text: await tool.run((params.arguments ?? {}) as Args) }] } });
		} catch (e) {
			const message = (e as Error & { shortMessage?: string }).shortMessage ?? (e as Error).message;
			console.error(`${tool.name} failed: ${message}`);
			return send({ id, result: { isError: true, content: [{ type: "text", text: `error: ${message}` }] } });
		}
	}
	send({ id, error: { code: -32601, message: `method not found: ${method}` } });
}

if (import.meta.main) {
	createInterface({ input: process.stdin }).on("line", (line) => {
		if (!line.trim()) return;
		let m: Msg;
		try {
			m = JSON.parse(line);
		} catch {
			return send({ id: null, error: { code: -32700, message: "parse error" } });
		}
		handle(m).catch((e) => send({ id: m.id ?? null, error: { code: -32603, message: String((e as Error).message) } }));
	});
	console.error(`propium-mcp ${VERSION} on stdio · vault ${VAULT}`);
}
