"use strict";
/*
 * Anonymous journey analytics for the Eaglercraft 1.21.1 (TeaVM) web app.
 *
 * Design rules:
 *   - Every event goes through the single track() function.
 *   - While POSTHOG_CONFIG.apiKey is empty, the module is completely inert:
 *     it sends nothing, stores nothing, and the PostHog snippet in
 *     index.html never loads.
 *   - Do Not Track is respected: no snippet load and no event.
 *   - The only identifier is an anonymous per-tab session id kept in
 *     sessionStorage. No usernames, no other identifiers, no payload
 *     that can hold sensitive data (error messages are reduced to a
 *     short error_type string).
 */
(function () {
	// =========================================================================
	// POSTHOG CONFIG — the single place to wire up analytics.
	//
	// Fill both values when the PostHog project is connected:
	//   apiKey: the PostHog public project API key (starts with "phc_").
	//   host:   the PostHog api_host, e.g. "https://eu.i.posthog.com".
	//           Leave empty to use "https://us.i.posthog.com".
	//
	// While apiKey is empty, nothing is loaded and nothing is sent.
	// =========================================================================
	var POSTHOG_CONFIG = {
		apiKey: "",
		host: ""
	};

	var DEFAULT_API_HOST = "https://us.i.posthog.com";
	var SESSION_STORAGE_KEY = "eagler_analytics_sid";

	function doNotTrackEnabled() {
		var dnt = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
		return dnt === "1" || dnt === "yes";
	}

	function config() {
		return {
			apiKey: POSTHOG_CONFIG.apiKey,
			apiHost: POSTHOG_CONFIG.host || DEFAULT_API_HOST
		};
	}

	function isEnabled() {
		return POSTHOG_CONFIG.apiKey !== "" && !doNotTrackEnabled();
	}

	function makeSessionId() {
		if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
			return crypto.randomUUID();
		}
		return "anon-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
	}

	function getSessionId() {
		try {
			var sid = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
			if (!sid) {
				sid = makeSessionId();
				window.sessionStorage.setItem(SESSION_STORAGE_KEY, sid);
			}
			return sid;
		} catch (e) {
			// Storage blocked (private mode, disabled cookies): stay anonymous
			// and keep the event without a session id.
			return null;
		}
	}

	// Reduce any thrown error to a short, non-sensitive error_type string.
	// Raw messages and stack traces are never sent.
	function classifyError(err) {
		var message = err && err.message ? String(err.message) : "";
		if (message.indexOf("main is not defined") !== -1) {
			return "main_not_defined";
		}
		if (err && err.name) {
			var name = String(err.name).toLowerCase().replace(/[^a-z0-9_]/g, "");
			if (name) {
				return name.slice(0, 40);
			}
		}
		return "unknown";
	}

	// Single funnel: every analytics event goes through this function.
	function track(eventName, properties) {
		if (!isEnabled()) {
			return;
		}
		var props = properties || {};
		var sid = getSessionId();
		if (sid) {
			props.session_id = sid;
		}
		var posthog = window.posthog;
		if (posthog && typeof posthog.capture === "function") {
			try {
				posthog.capture(eventName, props);
			} catch (e) {
				// Analytics must never break the game.
			}
		}
	}

	// Fires "game_started" once the game inserts a canvas into its
	// container element. This is the only game-start signal reachable
	// from outside the compiled TeaVM bundle.
	function watchGameStart(containerId) {
		if (!isEnabled()) {
			return;
		}
		var container = document.getElementById(containerId);
		if (!container || typeof MutationObserver === "undefined") {
			return;
		}
		function finish(observer) {
			if (container.querySelector("canvas")) {
				if (observer) {
					observer.disconnect();
				}
				track("game_started", {});
				return true;
			}
			return false;
		}
		if (finish(null)) {
			return;
		}
		var observer = new MutationObserver(function () {
			finish(observer);
		});
		observer.observe(container, { childList: true, subtree: true });
	}

	window.EaglerAnalytics = {
		track: track,
		isEnabled: isEnabled,
		config: config,
		classifyError: classifyError,
		watchGameStart: watchGameStart
	};
})();
