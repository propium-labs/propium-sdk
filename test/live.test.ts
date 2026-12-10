import assert from "node:assert/strict";
import { test } from "node:test";
import { readVaultEvents, readVaultState } from "../src/live.ts";
import { describe, units } from "../bin/propium.ts";

const state = [[10, 20, 60, 100n * 10n ** 18n, 100n * 10n ** 18n, 100n * 10n ** 18n, 50], 0n, 0n, 0n, 0n, 0n, false, false, "0x01", "0x02", "0x03", "0x0000000000000000000000000000000000000000", 1_000_000n];

test("readVaultState pushes the price first and maps every read", async () => {
	let names: string[] = [];
	const client = { multicall: async ({ contracts }: { contracts: { functionName: string }[] }) => ((names = contracts.map((c) => c.functionName)), ["0x", ...state]) };
	const feed = { update: {} as never, signature: "0x" as const };
	const s = await readVaultState(client as never, { feed });
	assert.equal(names[0], "pushPrice");
	assert.equal(names.at(-1), "convertToAssets");
	assert.equal(s.params.maxAge, 60);
	assert.equal(s.sharePrice, 1_000_000n);
	assert.equal(s.owner, "0x01");
	assert.equal(s.pendingOwner, "0x02");
});

test("readVaultState without a feed reads only", async () => {
	const client = { multicall: async ({ contracts }: { contracts: { functionName: string }[] }) => (assert.notEqual(contracts[0].functionName, "pushPrice"), state) };
	const s = await readVaultState(client as never);
	assert.equal(s.params.feeBps, 10);
});

test("readVaultEvents walks the range in windows and keeps every block", async () => {
	const windows: [bigint, bigint][] = [];
	const client = {
		getBlockNumber: async () => 1_250_000n,
		getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => (windows.push([fromBlock, toBlock]), []),
	};
	await readVaultEvents(client as never, { fromBlock: 0n, step: 500_000n });
	assert.deepEqual(windows, [[0n, 499_999n], [500_000n, 999_999n], [1_000_000n, 1_250_000n]]);
});

test("units formats fixed-point values without float rounding", () => {
	assert.equal(units(1_234_567_890n, 6, 2), "1,234.56");
	assert.equal(units(-15_867_156_000_000_000_000n, 18, 6), "-15.867156");
	assert.equal(units(100n * 10n ** 18n, 18, 0), "100");
});

test("describe reads the launch events", () => {
	const ev = (eventName: string, args: Record<string, unknown>) => describe({ blockNumber: 1n, transactionHash: "0x", logIndex: 0, eventName, args });
	assert.equal(ev("OwnershipTransferStarted", { previousOwner: "0xc8AE147FDd87eafd0B33Ede243e36c7341CDeb8a", newOwner: "0x7BF9CD258a856c5A030512e2b819000E6E7d892e" }), "owner transfer started → 0x7BF9…892e (must accept)");
	assert.match(ev("ParamsSet", { p: { feeBps: 10, skewBps: 20, maxAge: 60, maxInventory: 100n * 10n ** 18n, hedgeLimitBps: 50 } }), /^fee 10 bp · skew 20 bp · max age 60 s · max inventory 100 HYPE/);
});
