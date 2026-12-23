// Serves .output/demo locally the way Cloudflare Pages would: the `_headers` rules, and index.html for
// app routes. Usage: node scripts/demo/serve.mjs [port]
import { readFileSync, statSync } from "node:fs";
import http from "node:http";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DIR = resolve(dirname(fileURLToPath(import.meta.url)), "../../.output/demo");
const PORT = Number(process.argv[2] || 5007);

const TYPES = {
	".html": "text/html; charset=utf-8",
	".js": "application/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".ico": "image/x-icon",
	".wasm": "application/wasm",
	".webmanifest": "application/manifest+json",
	".woff2": "font/woff2",
	".txt": "text/plain; charset=utf-8",
};

// `_headers`: a path pattern, then indented "Name: value" lines.
const rules = [];
for (const line of readFileSync(join(DIR, "_headers"), "utf8").split("\n")) {
	if (/^\S/.test(line)) {
		const pattern = line
			.trim()
			.replace(/[.+?^${}()|[\]\\]/g, "\\$&")
			.replaceAll("*", ".*");
		rules.push({ re: new RegExp(`^${pattern}$`), headers: {} });
	} else if (line.trim() && rules.length) {
		const at = line.indexOf(":");
		rules.at(-1).headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
	}
}

function isFile(path) {
	try {
		return statSync(path).isFile();
	} catch {
		return false;
	}
}

http
	.createServer((req, res) => {
		const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
		let file = join(DIR, url);
		if (!file.startsWith(DIR) || !isFile(file)) {
			file = join(DIR, "index.html");
		}
		const headers = { "Content-Type": TYPES[extname(file)] ?? "application/octet-stream" };
		for (const rule of rules) {
			if (rule.re.test(url)) {
				Object.assign(headers, rule.headers);
			}
		}
		res.writeHead(200, headers);
		res.end(readFileSync(file));
	})
	.listen(PORT, () => console.log(`Demo on http://localhost:${PORT}`));
