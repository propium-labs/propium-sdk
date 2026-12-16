#!/usr/bin/env node
// propium: read the live Propium vault on Elysium from a terminal. Read-only: it never asks for a key or sends a transaction.
import { createPublicClient, http } from "viem";
import { VAULT, eventLine, fetchFeed, limitLines, parseAmount, quoteLines, quoteLive, readPropToken, readSwapLimits, readVaultEvents, readVaultState, rows, tokenRows, vaultRows } from "../src/index.ts";

const HELP = `propium: read the live Propium vault on Elysium (read-only)

  propium vault                 NAV, share price, inventory, limits, owner, feed
  propium events [--from N]     every event the vault emitted since it was deployed
  propium quote <usd> buy       buy HYPE with <usd> USDC: SDK preview vs the contract's own quote, then a swap check
  propium quote <hype> sell     sell <hype> HYPE: same checks
  propium limits                largest buy and sell the vault takes now, and the cost at five sizes
  propium token                 $PROP on-chain: supply, owner, code, admin functions, burned

  --rpc URL                     Elysium RPC (default: ELYSIUM_RPC_URL or the public RPC)

For AI agents: propium-mcp (node bin/mcp.ts) serves the same reads over MCP.`;

const args = process.argv.slice(2);
const flag = (name: string) => {
	const i = args.indexOf(name);
	return i < 0 ? undefined : args.splice(i, 2)[1];
};
const rpc = flag("--rpc") ?? process.env.ELYSIUM_RPC_URL ?? "https://rpc.elysium.kinetiq.xyz";
const from = flag("--from");
const client = createPublicClient({ transport: http(rpc) });

async function vault() {
	const [blockNumber, feed] = await Promise.all([client.getBlockNumber(), fetchFeed(VAULT)]);
	console.log(rows(vaultRows(await readVaultState(client, { feed, blockNumber }), feed, blockNumber)));
}

async function events() {
	const list = await readVaultEvents(client, { fromBlock: from ? BigInt(from) : undefined });
	for (const e of list) console.log(eventLine(e));
	console.log(`${list.length} events`);
}

async function quote(amount: string, side: string) {
	if (!amount || !["buy", "sell"].includes(side)) throw new Error("usage: propium quote <amount> buy|sell");
	const sellHype = side === "sell";
	console.log(quoteLines(await quoteLive(client, { sellHype, amountIn: parseAmount(amount, sellHype ? 18 : 6) }), amount));
}

const limits = async () => console.log(limitLines(await readSwapLimits(client)));
const token = async () => console.log(rows(tokenRows(await readPropToken(client))));

const [cmd, ...rest] = args;
const run: Record<string, () => Promise<void>> = { vault, events, limits, token, quote: () => quote(rest[0], rest[1]) };
if (!cmd || !run[cmd]) console.log(HELP);
else run[cmd]().catch((e: Error & { shortMessage?: string }) => { console.error(e.shortMessage ?? e.message); process.exit(1); });
