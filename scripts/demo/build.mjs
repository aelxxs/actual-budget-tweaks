// Builds the live demo: Actual's static web app with ABT injected, as the sidecar does, plus a boot
// script that skips Actual's setup. Run `pnpm build` first. Output: .output/demo
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const EXT = join(ROOT, ".output/chrome-mv3");
const OUT = join(ROOT, ".output/demo");
const ACTUAL_VERSION = process.env.ACTUAL_VERSION || "latest";

if (!existsSync(join(EXT, "browser-shim.js"))) {
	console.error("Run `pnpm build` first: .output/chrome-mv3 has no browser-shim.js.");
	process.exit(1);
}

const tmp = mkdtempSync(join(tmpdir(), "abt-demo-"));
const tarball = execFileSync(
	"npm",
	["pack", `@actual-app/web@${ACTUAL_VERSION}`, "--silent", "--pack-destination", tmp],
	{ encoding: "utf8" },
).trim();
execFileSync("tar", ["xzf", join(tmp, tarball), "-C", tmp]);
const actual = JSON.parse(readFileSync(join(tmp, "package/package.json"), "utf8")).version;

rmSync(OUT, { recursive: true, force: true });
cpSync(join(tmp, "package/build"), OUT, {
	recursive: true,
	filter: (src) => !src.endsWith(".map"),
});
cpSync(EXT, join(OUT, "abt"), { recursive: true });
rmSync(tmp, { recursive: true, force: true });

const abtVersion = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const shim = join(OUT, "abt/browser-shim.js");
writeFileSync(shim, readFileSync(shim, "utf8").replace("__ABT_VERSION__", abtVersion));

const settings = readFileSync(join(ROOT, "scripts/demo-settings.json"), "utf8");
const boot = readFileSync(join(ROOT, "scripts/demo/boot.js"), "utf8");
writeFileSync(
	join(OUT, "abt/demo-boot.js"),
	boot.replace("__DEMO_SETTINGS__", JSON.stringify(JSON.parse(settings))),
);

// The sidecar's injection, with the demo's boot script first.
const INJECTION = `
		<script src="/abt/demo-boot.js"></script>
		<script src="/abt/browser-shim.js"></script>
		<script src="/abt/content-scripts/overlay-preload.js"></script>
		<link rel="stylesheet" href="/abt/css/base.css">
		<link rel="stylesheet" href="/abt/content-scripts/content.css">
		<script src="/abt/content-scripts/actual-api-bridge.js"></script>
		<script src="/abt/content-scripts/content.js"></script>
	</body>`;
const index = join(OUT, "index.html");
writeFileSync(index, readFileSync(index, "utf8").replace("</body>", INJECTION));

// Actual's service worker precaches index.html; a new revision makes returning visitors refetch it.
const revision = createHash("sha1").update(INJECTION).update(abtVersion).digest("hex").slice(0, 8);
const sw = join(OUT, "sw.js");
writeFileSync(
	sw,
	readFileSync(sw, "utf8").replace(
		/(\{url:["']\/?index\.html["'],revision:["'])([^"']+)(["']\})/,
		(_, before, rev, after) => `${before}${rev}-abt-${revision}${after}`,
	),
);

// Account icons and the emoji picker load images from these hosts, as in the sidecar's policy.
const headers = join(OUT, "_headers");
writeFileSync(
	headers,
	readFileSync(headers, "utf8").replaceAll(
		"img-src 'self' blob: data:;",
		"img-src 'self' blob: data: https://t1.gstatic.com https://cdn.jsdelivr.net;",
	),
);

// Workers reject Actual's `/* /index.html 200` rule as a loop; wrangler.jsonc's SPA mode does its job.
rmSync(join(OUT, "_redirects"), { force: true });

console.log(`Demo built in .output/demo: Actual ${actual}, ABT ${abtVersion}.`);
