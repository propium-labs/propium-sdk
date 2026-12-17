// Protocol checks that need no network: handshake, tool list, bad input, unknown method.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { test } from "node:test";

test("propium-mcp speaks MCP over stdio", async () => {
	const p = spawn(process.execPath, ["bin/mcp.ts"], { stdio: ["pipe", "pipe", "ignore"] });
	const replies: Record<string, { result?: any; error?: any }> = {};
	let buf = "";
	p.stdout.on("data", (d) => {
		buf += d;
		for (let i; (i = buf.indexOf("\n")) >= 0; buf = buf.slice(i + 1)) { const m = JSON.parse(buf.slice(0, i)); replies[m.id] = m; }
	});
	const send = (m: object) => p.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
	send({ id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } });
	send({ method: "notifications/initialized" });
	send({ id: 2, method: "tools/list" });
	send({ id: 3, method: "tools/call", params: { name: "quote", arguments: { side: "buy", amount: "1e3" } } });
	send({ id: 4, method: "nope" });
	send({ id: 5, method: "tools/call", params: { name: "swap", arguments: {} } });
	for (let i = 0; i < 100 && Object.keys(replies).length < 5; i++) await new Promise((r) => setTimeout(r, 50));
	p.kill();
	assert.equal(replies[1].result.protocolVersion, "2025-06-18");
	assert.equal(replies[1].result.serverInfo.name, "propium-mcp");
	assert.deepEqual(replies[2].result.tools.map((t: { name: string }) => t.name), ["vault_state", "quote", "swap_limits", "hedge_plan", "funding_carry", "vault_events", "prop_token"]);
	assert.ok(replies[2].result.tools.every((t: { annotations: { readOnlyHint: boolean } }) => t.annotations.readOnlyHint));
	assert.equal(replies[3].result.isError, true);
	assert.match(replies[3].result.content[0].text, /not an amount/);
	assert.equal(replies[4].error.code, -32601);
	assert.equal(replies[5].error.code, -32602);
});
