import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SOURCE = join(import.meta.dir, "../src/index.ts");
const RUNTIME_KEY = "@pingpolls/svelte-adapter-bun-isr/runtime";

/** A process that hammers one shared store for `ms`, yielding so its timers run. */
function writer(path: string, ms: number) {
	const script = `
globalThis[${JSON.stringify(RUNTIME_KEY)}] = { intercept: null, sharedPath: ${JSON.stringify(path)} };
const { sharedStore } = await import(${JSON.stringify(SOURCE)});
const store = sharedStore("load");
const end = Date.now() + ${ms};
let n = 0;
while (Date.now() < end) {
	for (let i = 0; i < 500; i++) store.hit("k" + (n++ % 5000), 60);
	await Bun.sleep(0);
}
console.log(n);
`;
	return Bun.spawn([process.execPath, "-e", script], {
		stdout: "pipe",
		stderr: "inherit",
	});
}

describe("sharedStore checkpoints", () => {
	test("the WAL stays bounded under saturated writes from several processes", async () => {
		const dir = mkdtempSync(join(tmpdir(), "shared-store-test-"));
		const path = join(dir, "store.sqlite");
		try {
			// Like the supervisor, prepare the file (WAL mode, table) before the workers race.
			await writer(path, 10).exited;
			const procs = [
				writer(path, 4000),
				writer(path, 4000),
				writer(path, 4000),
			];
			const counts = await Promise.all(
				procs.map(async (proc) => {
					await proc.exited;
					return Number((await new Response(proc.stdout).text()).trim());
				}),
			);
			for (const count of counts) expect(count).toBeGreaterThan(0);

			const wal = statSync(`${path}-wal`, { throwIfNoEntry: false });
			// A RESTART happens past 4096 pages (~16 MB); allow a second of growth on top.
			expect(wal?.size ?? 0).toBeLessThan(96 * 1024 * 1024);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	}, 30_000);
});
