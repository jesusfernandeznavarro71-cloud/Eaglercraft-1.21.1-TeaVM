"use strict";
/*
 * Dependency-free tests for analytics.js and its index.html wiring.
 * Run with: node tests/analytics.test.js
 *
 * analytics.js is executed inside a Node `vm` context with fake browser
 * globals, so the module itself needs no build step and no browser.
 */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");

const ROOT = path.join(__dirname, "..");
const ANALYTICS_SOURCE = fs.readFileSync(path.join(ROOT, "analytics.js"), "utf8");
const INDEX_HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");

function loadAnalytics(options) {
	const opts = options || {};
	let source = ANALYTICS_SOURCE;
	if (opts.apiKey) {
		// Simulate filling in the POSTHOG_CONFIG constant.
		source = source.replace('apiKey: ""', 'apiKey: "' + opts.apiKey + '"');
	}
	const captures = [];
	const store = new Map();
	let observerInstance = null;
	let container = null;

	class FakeMutationObserver {
		constructor(callback) {
			this.callback = callback;
			this.observed = null;
			this.disconnected = false;
			observerInstance = this;
		}
		observe(target) {
			this.observed = target;
		}
		disconnect() {
			this.disconnected = true;
		}
	}

	const context = {
		console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
		navigator: { doNotTrack: opts.doNotTrack },
		MutationObserver: FakeMutationObserver,
		sessionStorage: {
			getItem: (k) => (store.has(k) ? store.get(k) : null),
			setItem: (k, v) => {
				if (opts.storageBlocked) {
					throw new Error("storage blocked");
				}
				store.set(k, String(v));
			}
		},
		document: {
			referrer: "https://referrer.example/page",
			getElementById: (id) => (id === "game_frame" ? container : null)
		}
	};
	context.window = context;
	vm.createContext(context);
	vm.runInContext(source, context);

	const analytics = context.EaglerAnalytics;
	assert.ok(analytics, "module must expose window.EaglerAnalytics");

	return {
		analytics,
		captures,
		context,
		setPosthogStub() {
			context.posthog = {
				capture(name, props) {
					captures.push({ name, props });
				}
			};
		},
		setContainer(hasCanvas) {
			container = {
				tagName: "BODY",
				hasCanvas: !!hasCanvas,
				querySelector: (sel) =>
					sel === "canvas" && container.hasCanvas ? { tagName: "CANVAS" } : null
			};
			return container;
		},
		setContainerCanvas(hasCanvas) {
			container.hasCanvas = !!hasCanvas;
		},
		getObserver() {
			return observerInstance;
		}
	};
}

let passed = 0;
let failed = 0;
function test(name, fn) {
	try {
		fn();
		passed += 1;
		console.log("ok   - " + name);
	} catch (e) {
		failed += 1;
		console.log("FAIL - " + name);
		console.log("       " + (e && e.message ? e.message : e));
	}
}

// --- module is inert while the config key is empty -------------------------

test("config is shipped empty: POSTHOG_CONFIG apiKey left blank", () => {
	assert.ok(
		/POSTHOG_CONFIG = \{[^}]*apiKey: ""/.test(ANALYTICS_SOURCE),
		"POSTHOG_CONFIG.apiKey must be empty in analytics.js"
	);
});

test("isEnabled() is false and track() is a no-op while the key is empty", () => {
	const t = loadAnalytics();
	assert.equal(t.analytics.isEnabled(), false);
	const cfg = t.analytics.config();
	assert.equal(cfg.apiKey, "");
	assert.equal(cfg.apiHost, "https://us.i.posthog.com");
	t.setPosthogStub();
	t.analytics.track("page_view", { referrer: "https://x.example/" });
	assert.equal(t.captures.length, 0, "no event must be sent while disabled");
});

test("with a key set, track() routes events through window.posthog.capture", () => {
	const t = loadAnalytics({ apiKey: "phc_test_key" });
	assert.equal(t.analytics.isEnabled(), true);
	assert.equal(
		t.analytics.config().apiHost,
		"https://us.i.posthog.com",
		"empty host must fall back to the default api host"
	);
	t.setPosthogStub();
	t.analytics.track("page_view", {
		referrer: "https://referrer.example/page",
		screen_width: 1920,
		screen_height: 1080
	});
	assert.equal(t.captures.length, 1);
	assert.equal(t.captures[0].name, "page_view");
	assert.equal(t.captures[0].props.referrer, "https://referrer.example/page");
	assert.equal(t.captures[0].props.screen_width, 1920);
	assert.equal(t.captures[0].props.screen_height, 1080);
	assert.ok(t.captures[0].props.session_id, "events carry an anonymous session id");
});

test("a custom host in the config wins over the default", () => {
	const source = ANALYTICS_SOURCE.replace('host: ""', 'host: "https://eu.i.posthog.com"')
		.replace('apiKey: ""', 'apiKey: "phc_test_key"');
	const context = { navigator: { doNotTrack: undefined }, console: { log() {} } };
	context.window = context;
	vm.createContext(context);
	vm.runInContext(source, context);
	assert.equal(context.EaglerAnalytics.config().apiHost, "https://eu.i.posthog.com");
});

test("session id is stable across events within one tab session", () => {
	const t = loadAnalytics({ apiKey: "phc_test_key" });
	t.setPosthogStub();
	t.analytics.track("game_boot_started", {});
	t.analytics.track("game_boot_result", { success: true, error_type: "none" });
	assert.equal(t.captures.length, 2);
	assert.equal(t.captures[0].props.session_id, t.captures[1].props.session_id);
});

test("Do Not Track disables everything, even with a key set", () => {
	const t = loadAnalytics({ apiKey: "phc_test_key", doNotTrack: "1" });
	assert.equal(t.analytics.isEnabled(), false);
	t.setPosthogStub();
	t.analytics.track("page_view", {});
	t.analytics.watchGameStart("game_frame");
	assert.equal(t.captures.length, 0);
});

test("blocked sessionStorage does not break tracking (event has no session id)", () => {
	const t = loadAnalytics({ apiKey: "phc_test_key", storageBlocked: true });
	assert.equal(t.analytics.isEnabled(), true);
	t.setPosthogStub();
	t.analytics.track("page_view", {});
	assert.equal(t.captures.length, 1);
	assert.equal(t.captures[0].props.session_id, undefined);
});

test("track() never throws even if posthog.capture explodes", () => {
	const t = loadAnalytics({ apiKey: "phc_test_key" });
	t.context.posthog = {
		capture() {
			throw new Error("posthog down");
		}
	};
	assert.doesNotThrow(() => t.analytics.track("page_view", {}));
});

// --- error classification --------------------------------------------------

test("classifyError reduces known errors to short, safe strings", () => {
	const t = loadAnalytics();
	assert.equal(
		t.analytics.classifyError(new ReferenceError("main is not defined")),
		"main_not_defined"
	);
	assert.equal(t.analytics.classifyError(new TypeError("x is null")), "typeerror");
	assert.equal(t.analytics.classifyError({}), "unknown");
	assert.equal(t.analytics.classifyError(null), "unknown");
	assert.equal(
		t.analytics.classifyError(new Error("secret server path /home/user")),
		"error"
	);
});

// --- game start signal -------------------------------------------------------

test("watchGameStart fires game_started when a canvas appears in the container", () => {
	const t = loadAnalytics({ apiKey: "phc_test_key" });
	t.setPosthogStub();
	const container = t.setContainer(false);
	t.analytics.watchGameStart("game_frame");
	assert.equal(t.captures.length, 0, "no event before the canvas exists");
	const observer = t.getObserver();
	assert.ok(observer, "a MutationObserver must be attached");
	assert.equal(observer.observed, container);
	// Game boots and inserts a canvas into the same container element.
	t.setContainerCanvas(true);
	observer.callback();
	assert.equal(t.captures.length, 1);
	assert.equal(t.captures[0].name, "game_started");
	assert.ok(t.captures[0].props.session_id);
	assert.equal(observer.disconnected, true, "observer disconnects after firing once");
});

test("watchGameStart fires immediately if the canvas already exists", () => {
	const t = loadAnalytics({ apiKey: "phc_test_key" });
	t.setPosthogStub();
	t.setContainer(true);
	t.analytics.watchGameStart("game_frame");
	assert.equal(t.captures.length, 1);
	assert.equal(t.captures[0].name, "game_started");
	assert.equal(t.getObserver(), null, "no observer needed");
});

test("watchGameStart is a safe no-op with a missing container", () => {
	const t = loadAnalytics({ apiKey: "phc_test_key" });
	t.setPosthogStub();
	assert.doesNotThrow(() => t.analytics.watchGameStart("game_frame"));
	assert.equal(t.captures.length, 0);
});

// --- index.html wiring -------------------------------------------------------

test("index.html loads analytics.js before classes.js and guards the PostHog snippet", () => {
	const analyticsTag = INDEX_HTML.indexOf('src="analytics.js"');
	const snippetGuard = INDEX_HTML.indexOf("analytics.isEnabled()");
	const classesTag = INDEX_HTML.indexOf('src="classes.js"');
	assert.ok(analyticsTag > -1, "index.html must include analytics.js");
	assert.ok(snippetGuard > -1, "the PostHog snippet must be guarded by isEnabled()");
	assert.ok(classesTag > -1, "index.html must still include classes.js");
	assert.ok(
		analyticsTag < snippetGuard && snippetGuard < classesTag,
		"order must be: analytics.js, guarded snippet, classes.js"
	);
});

test("index.html wires the required journey events", () => {
	assert.ok(/analytics\.track\("page_view"/.test(INDEX_HTML), "page_view event");
	assert.ok(/analytics\.track\("game_boot_started"/.test(INDEX_HTML), "game_boot_started event");
	assert.ok(/analytics\.track\("game_boot_result"/.test(INDEX_HTML), "game_boot_result event");
	assert.ok(/watchGameStart\("game_frame"\)/.test(INDEX_HTML), "game start signal");
	assert.ok(/classifyError\(err\)/.test(INDEX_HTML), "boot errors reduced to error_type");
	assert.ok(
		!/analytics\.track\([^)]*\bmessage\b/.test(INDEX_HTML),
		"raw error messages must not be tracked"
	);
});

test("index.html passes success and error_type to game_boot_result on both paths", () => {
	const successCalls = INDEX_HTML.match(/success: (true|false)/g) || [];
	assert.ok(successCalls.includes("success: true"));
	assert.ok(successCalls.includes("success: false"));
	const errorTypes = INDEX_HTML.match(/error_type: "[a-z_]+"/g) || [];
	assert.ok(errorTypes.includes('error_type: "none"'));
	assert.ok(errorTypes.includes('error_type: "file_protocol"'));
});

console.log("");
console.log(passed + " passed, " + failed + " failed");
if (failed > 0) {
	process.exitCode = 1;
}