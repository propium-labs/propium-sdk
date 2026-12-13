// $PROP checked on-chain: the ERC-20 facts, whether anyone owns it, whether its code can change,
// and which admin functions its implementation exposes.
import { erc20Abi, getAddress, type Address, type Hex, type PublicClient } from "viem";
import { PROP_TOKEN } from "./constants.ts";

const DEAD = "0x000000000000000000000000000000000000dEaD";
const ADMIN: Record<string, Record<string, string>> = {
	mint: { "40c10f19": "mint(address,uint256)", a0712d68: "mint(uint256)" },
	pause: { "8456cb59": "pause()", "3f4ba83a": "unpause()" },
	blacklist: { f9f92be4: "blacklist(address)", "44337ea1": "addToBlacklist(address)", "153b0d1e": "setBlacklist(address,bool)", "9c0db5f3": "setBots(address[],bool)" },
	fee: { "69fe0e2d": "setFee(uint256)", "0b78f9c0": "setFees(uint256,uint256)", c647b20e: "setTaxes(uint256,uint256)", "437823ec": "excludeFromFee(address)" },
	upgrade: { "3659cfe6": "upgradeTo(address)", "4f1ef286": "upgradeToAndCall(address,bytes)" },
	ownership: { "8da5cb5b": "owner()", f2fde38b: "transferOwnership(address)", "715018a6": "renounceOwnership()" },
};

/** The implementation an EIP-1167 minimal proxy points to, or null. That pointer is in the code itself, so it can never change. */
export function cloneTarget(code: Hex | undefined): Address | null {
	const m = /^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/i.exec(code ?? "");
	return m ? getAddress(`0x${m[1]}`) : null;
}

/**
 * Admin functions whose selector the bytecode pushes (PUSH4), by group.
 * shortcut: a selector scan, not a source read; a renamed admin function slips through. Read the verified source for certainty.
 */
export function adminFunctions(code: Hex): Record<string, string[]> {
	const pushed = new Set<string>();
	const h = code.slice(2).toLowerCase();
	for (let i = 0; i < h.length; i += 2) {
		const op = parseInt(h.slice(i, i + 2), 16);
		if (op === 0x63) pushed.add(h.slice(i + 2, i + 10));
		if (op >= 0x60 && op <= 0x7f) i += (op - 0x5f) * 2; // skip PUSH data so it is not read as opcodes
	}
	const out: Record<string, string[]> = {};
	for (const [group, sels] of Object.entries(ADMIN)) {
		const hit = Object.entries(sels).filter(([s]) => pushed.has(s)).map(([, sig]) => sig);
		if (hit.length) out[group] = hit;
	}
	return out;
}

export type PropToken = Awaited<ReturnType<typeof readPropToken>>;

export async function readPropToken(client: Pick<PublicClient, "getCode" | "readContract" | "call">, address: Address = PROP_TOKEN) {
	const read = <F extends "name" | "symbol" | "decimals" | "totalSupply">(functionName: F) => client.readContract({ address, abi: erc20Abi, functionName });
	const [code, name, symbol, decimals, totalSupply, burned, owner] = await Promise.all([
		client.getCode({ address }),
		read("name"), read("symbol"), read("decimals"), read("totalSupply"),
		client.readContract({ address, abi: erc20Abi, functionName: "balanceOf", args: [DEAD] }),
		client.call({ to: address, data: "0x8da5cb5b" }).then((r) => (r.data && r.data.length === 66 ? getAddress(`0x${r.data.slice(26)}`) : null), () => null),
	]);
	if (!code || code === "0x") throw new Error(`no contract at ${address}`);
	const implementation = cloneTarget(code);
	const logic = implementation ? await client.getCode({ address: implementation }) : code;
	return { address, name, symbol, decimals, totalSupply, burned, owner, implementation, adminFunctions: adminFunctions(logic ?? "0x") };
}
