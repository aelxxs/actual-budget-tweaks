import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import http from "node:http";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";

const SERVER = fileURLToPath(new URL("../docker/server.ts", import.meta.url));
const TIMEOUT = { timeout: 10_000 };

let actual;
let sidecar;
let origin;
let onRequest;

async function listen(server) {
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	return server.address().port;
}

async function freePort() {
	const probe = http.createServer();
	const port = await listen(probe);
	probe.close();
	await once(probe, "close");
	return port;
}

before(async () => {
	actual = http.createServer((req, res) => onRequest(req, res));
	const actualPort = await listen(actual);
	const port = await freePort();
	origin = `http://127.0.0.1:${port}`;
	sidecar = spawn(process.execPath, [SERVER], {
		env: {
			...process.env,
			PORT: String(port),
			ACTUAL_ORIGIN: `http://127.0.0.1:${actualPort}`,
			ABT_VERSION: "test",
		},
		stdio: ["ignore", "pipe", "inherit"],
	});
	await Promise.race([
		once(sidecar.stdout, "data"),
		once(sidecar, "exit").then(() => {
			throw new Error("sidecar exited before listening");
		}),
	]);
}, TIMEOUT);

after(() => {
	sidecar?.kill("SIGKILL");
	actual?.closeAllConnections();
	actual?.close();
});

test("malformed chart encoding returns 400 and the sidecar stays up", TIMEOUT, async () => {
	onRequest = (_req, res) => res.writeHead(200, { "Content-Type": "text/plain" }).end("ok");
	const bad = await fetch(`${origin}/abt-api/yahoo-chart/%E0%A4%A`, { headers: { origin } });
	assert.equal(bad.status, 400);
	const next = await fetch(`${origin}/next`);
	assert.equal(await next.text(), "ok");
	assert.equal(sidecar.exitCode, null);
});

for (const type of ["text/plain", "text/html"]) {
	test(`client closes when Actual disconnects mid-response (${type})`, TIMEOUT, async () => {
		onRequest = (_req, res) => {
			res.writeHead(200, { "Content-Type": type });
			res.write("partial", () => setImmediate(() => res.destroy()));
		};
		await assert.rejects(
			fetch(`${origin}/partial`, { signal: AbortSignal.timeout(3_000) }).then((r) => r.text()),
			(err) => err.name !== "TimeoutError",
		);
		assert.equal(sidecar.exitCode, null);
	});
}

for (const streaming of [true, false]) {
	const when = streaming ? "mid-response" : "before the response";
	test(`upstream request stops when the client disconnects ${when}`, TIMEOUT, async () => {
		const received = Promise.withResolvers();
		const closed = Promise.withResolvers();
		onRequest = (_req, res) => {
			res.on("close", closed.resolve);
			if (streaming) {
				res.writeHead(200, { "Content-Type": "text/plain" });
				res.write("partial");
			}
			received.resolve();
		};
		const client = http.get(`${origin}/slow`);
		client.on("error", () => {});
		await (streaming ? once(client, "response") : received.promise);
		client.destroy();
		await closed.promise;
	});
}
