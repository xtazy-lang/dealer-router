const GITHUB = "https://github.com/xtazy-lang";

const REPOS = {
	dealer: "xtazy-dealer",
	xtazy: "xtazy",
	piko: "piko",
	rusttime: "xtazy-rusttime",
	std: "xtazy-std",
};

const PROXY_FILES = new Set([
	"version.txt",
	"targets.tsv",
	"targets.tsv.xsigfile",
	"xtazy.parts",
	"xtazy.parts.xsigfile",
]);

export default {
	async fetch(request) {
		const url = new URL(request.url);
		
		// This handles leading, trailing, and duplicate middle slashes cleanly
		const parts = url.pathname.split("/").filter(Boolean);

		if (request.method !== "GET" && request.method !== "HEAD") {
			return text("method not allowed\n", 405);
		}

		const route = resolveRoute(parts);
		if (!route) {
			return text("not found\n", 404);
		}

		if (route.kind === "proxy") {
			return proxy(route.url, request.method, route.isImmutable);
		}

		// Set cache headers on redirects as well
		const maxAge = route.isImmutable ? 31536000 : 300;
		return new Response(null, {
			status: 302,
			headers: {
				"Location": route.url,
				"Cache-Control": `public, max-age=${maxAge}`,
			},
		});
	},
};

function resolveRoute(parts) {
	if (parts.length === 0) {
		return latestReleaseFile("dealer", "version.txt", "proxy");
	}

	if (parts.length === 1) {
		const [first] = parts;
		if (first === "version.txt" || first === "targets.tsv" || first === "targets.tsv.xsigfile") {
			return latestReleaseFile("dealer", first, proxyOrRedirect(first));
		}
		if (isDealerArchive(first)) {
			return latestReleaseFile("dealer", first, "redirect");
		}
		if (REPOS[first]) {
			return latestReleaseFile(first, "version.txt", "proxy");
		}
		return null;
	}

	const [component, second, ...rest] = parts;
	if (!REPOS[component]) {
		return null;
	}

	if (second === "version.txt" && rest.length === 0) {
		return latestReleaseFile(component, "version.txt", "proxy");
	}

	if (isVersionTag(second) && rest.length > 0) {
		const filePath = rest.join("/");
		return versionedReleaseFile(component, second, filePath, proxyOrRedirect(filePath));
	}

	return null;
}

function latestReleaseFile(component, filePath, kind) {
	return {
		kind,
		url: `${GITHUB}/${REPOS[component]}/releases/latest/download/${filePath}`,
		isImmutable: false, // Latest files can change
	};
}

function versionedReleaseFile(component, version, filePath, kind) {
	return {
		kind,
		url: `${GITHUB}/${REPOS[component]}/releases/download/${version}/${filePath}`,
		isImmutable: true, // Specific version tags are immutable
	};
}

function proxyOrRedirect(filePath) {
	const fileName = filePath.split("/").pop();
	return PROXY_FILES.has(fileName) ? "proxy" : "redirect";
}

function isVersionTag(value) {
	return /^v\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?$/.test(value);
}

function isDealerArchive(value) {
	return /^dealer-\d+\.\d+\.\d+(?:[-+][A-Za-z0-9.-]+)?-.+\.tar\.gz$/.test(value);
}

async function proxy(targetUrl, method, isImmutable) {
	const upstream = await fetch(targetUrl, {
		method,
		redirect: "follow",
		headers: {
			"User-Agent": "xtazy-dealer-router",
		},
	});

	const headers = new Headers(upstream.headers);
	headers.delete("Set-Cookie");

	if (upstream.ok) {
		const maxAge = isImmutable ? 31536000 : 300;
		headers.set("Cache-Control", `public, max-age=${maxAge}`);
	} else {
		// Prevent aggressive caching of upstream errors (like 404s before a release finishes)
		headers.set("Cache-Control", "public, max-age=10");
	}

	return new Response(method === "HEAD" ? null : upstream.body, {
		status: upstream.status,
		statusText: upstream.statusText,
		headers,
	});
}

function text(body, status) {
	return new Response(body, {
		status,
		headers: {
			"Content-Type": "text/plain; charset=utf-8",
			"Cache-Control": "public, max-age=10",
		},
	});
}
