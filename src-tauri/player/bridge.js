(function() {
	// player/bridge.ts
	var POLL = 250;
	/** How long to wait for the page's player, and for its queue. */
	var PLAYER_WAIT = 3e4;
	var QUEUE_WAIT = 3e4;
	/** How long a requested track may take to show before the page's home screen means it is gone. */
	var REQUEST_WAIT = 15e3;
	/** The most queue rows sent at once. A longer queue is sent as the rows around the current one. */
	var MAX_ROWS = 500;
	function isRecord(value) {
		return typeof value === "object" && value !== null;
	}
	function isMethod(value) {
		return typeof value === "function";
	}
	/** The value at the end of a chain of properties, or `undefined`. */
	function field(value, ...names) {
		return names.reduce((at, name) => isRecord(at) ? at[name] : void 0, value);
	}
	/** Calls `target.name(...args)` if the page has such a method. */
	function call(target, name, ...args) {
		const method = field(target, name);
		if (!isMethod(method)) return {
			taken: false,
			value: void 0
		};
		return {
			taken: true,
			value: method.call(target, ...args)
		};
	}
	function text(value) {
		return typeof value === "string" ? value : null;
	}
	function number(value) {
		return typeof value === "number" && Number.isFinite(value) ? value : null;
	}
	function repeatOf(mode) {
		switch (mode) {
			case "NONE": return "off";
			case "ALL": return "all";
			case "ONE": return "one";
			default: return null;
		}
	}
	var player = () => document.getElementById("movie_player");
	var playerBar = () => document.querySelector("ytmusic-player-bar");
	var queueStore = () => field(document.querySelector("#queue"), "queue", "store", "store");
	function queueItems() {
		const items = field(call(queueStore(), "getState").value, "queue", "items");
		return Array.isArray(items) ? items : null;
	}
	/** What a queue row holds. A song with a video version is wrapped together with it. */
	function inner(row) {
		return field(row, "playlistPanelVideoRenderer") ?? field(row, "playlistPanelVideoWrapperRenderer", "primaryRenderer", "playlistPanelVideoRenderer");
	}
	function isSelected(row) {
		return field(inner(row), "selected") === true || field(row, "playlistPanelVideoWrapperRenderer", "selected") === true;
	}
	/** The words of a formatted text of the page. */
	function words(value) {
		const runs = field(value, "runs");
		if (!Array.isArray(runs)) return "";
		return runs.map((run) => text(field(run, "text")) ?? "").join("");
	}
	function queueRow(row) {
		const item = inner(row);
		const videoId = text(field(item, "videoId"));
		if (videoId === null) return null;
		const by = field(item, "longBylineText", "runs");
		const covers = field(item, "thumbnail", "thumbnails");
		const cover = Array.isArray(covers) ? covers.at(-1) : void 0;
		const length = words(field(item, "lengthText"));
		return {
			videoId,
			title: words(field(item, "title")),
			artist: Array.isArray(by) ? text(field(by[0], "text")) ?? "" : "",
			artwork: text(field(cover, "url")),
			length: length === "" ? null : length,
			selected: isSelected(row)
		};
	}
	/** The rows to send, or `null` when one cannot be read: leaving it out would move the rest. */
	function queueWindow(items) {
		const current = items.findIndex(isSelected);
		const offset = Math.max(0, Math.min(current - MAX_ROWS / 2, items.length - MAX_ROWS));
		const rows = [];
		for (const item of items.slice(offset, offset + MAX_ROWS)) {
			const row = queueRow(item);
			if (row === null) return null;
			rows.push(row);
		}
		return {
			offset,
			rows
		};
	}
	/** Plays one row of the queue, unless the page has reordered it since the app saw it. */
	function jump(index, track) {
		if (field(inner(queueItems()?.[index]), "videoId") !== track) return false;
		return call(document.querySelector("#queue"), "dispatch", {
			type: "SET_INDEX",
			payload: index
		}).taken;
	}
	function click(selector) {
		const element = document.querySelector(selector);
		if (!(element instanceof HTMLElement)) return false;
		element.click();
		return true;
	}
	function muted() {
		const { taken, value } = call(player(), "isMuted");
		return taken ? value === true : null;
	}
	function operate(operation, value, track) {
		switch (operation) {
			case "jump": return value !== null && track !== void 0 && jump(value, track);
			case "play": return call(player(), "playVideo").taken;
			case "pause": return call(player(), "pauseVideo").taken;
			case "next": return click(".next-button.ytmusic-player-bar") || call(player(), "nextVideo").taken;
			case "previous": return click(".previous-button.ytmusic-player-bar") || call(player(), "previousVideo").taken;
			case "seekTo": return value !== null && call(player(), "seekTo", value).taken;
			case "seekBy": {
				const now = number(call(player(), "getCurrentTime").value);
				if (value === null || now === null) return false;
				return call(player(), "seekTo", Math.max(0, now + value)).taken;
			}
			case "setVolume": return value !== null && (call(player(), "setVolume", value).taken || call(playerBar(), "updateVolume", value).taken);
			case "unmute": return muted() === false || call(player(), "unMute").taken;
			case "toggleMute": {
				const now = muted();
				if (now === null) return call(playerBar(), "onVolumeClick").taken;
				return call(player(), now ? "unMute" : "mute").taken;
			}
			case "toggleShuffle": return call(field(playerBar(), "queue"), "shuffle").taken || click(".shuffle.ytmusic-player-bar");
			case "cycleRepeat": return call(playerBar(), "onRepeatButtonClick").taken || click(".repeat.ytmusic-player-bar");
			default: return false;
		}
	}
	function run(operation, value, track) {
		try {
			return operate(operation, value, track);
		} catch {
			return false;
		}
	}
	/** Calls `ready` once `probe` is true, giving up after `limit`. */
	function when(probe, limit, ready) {
		const deadline = Date.now() + limit;
		const wait = window.setInterval(() => {
			if (probe()) {
				window.clearInterval(wait);
				ready();
			} else if (Date.now() > deadline) window.clearInterval(wait);
		}, POLL);
	}
	/** The address this page was loaded with; the site may rewrite `location` before this runs. */
	function loadedAddress() {
		const entry = performance.getEntriesByType("navigation")[0];
		return new URL(entry === void 0 || entry.name === "" ? location.href : entry.name, location.href);
	}
	function attach(post, element, video) {
		let adShowing = false;
		let lastUnavailable = null;
		const loaded = loadedAddress();
		const requested = loaded.pathname === "/watch" ? loaded.searchParams.get("v") : null;
		let requestSettled = requested === null;
		function unavailable(videoId) {
			if (videoId === null || videoId === "" || videoId === lastUnavailable) return;
			lastUnavailable = videoId;
			post({
				type: "unavailable",
				videoId
			});
		}
		function song() {
			if (adShowing) return;
			const response = call(player(), "getPlayerResponse").value;
			const details = field(response, "videoDetails");
			const videoId = text(field(details, "videoId"));
			const status = text(field(response, "playabilityStatus", "status"));
			if (status !== null && status !== "OK") {
				unavailable(videoId ?? new URL(location.href).searchParams.get("v"));
				return;
			}
			const title = text(field(details, "title"));
			if (videoId === null || title === null) return;
			if (location.pathname === "/watch") requestSettled = true;
			lastUnavailable = null;
			const covers = field(details, "thumbnail", "thumbnails");
			const cover = Array.isArray(covers) ? covers.at(-1) : void 0;
			const microformat = field(response, "microformat", "microformatDataRenderer");
			const canonical = text(field(microformat, "urlCanonical"));
			const seconds = Number(text(field(details, "lengthSeconds")) ?? NaN);
			post({
				type: "song",
				videoId,
				playlistId: canonical === null ? null : new URL(canonical, location.href).searchParams.get("list"),
				title,
				author: text(field(details, "author")) ?? "",
				seconds: Number.isFinite(seconds) ? seconds : null,
				artwork: text(field(cover, "url")),
				videoType: text(field(details, "musicVideoType")),
				owner: text(field(microformat, "pageOwnerDetails", "name"))
			});
		}
		/** A track that is gone reports nothing: the page drops to the home screen instead. */
		function requestDropped() {
			if (requestSettled) return true;
			if (location.pathname === "/watch") return false;
			requestSettled = true;
			unavailable(requested);
			return true;
		}
		function volume() {
			const level = number(call(player(), "getVolume").value);
			const off = muted();
			if (level !== null && off !== null) post({
				type: "volume",
				volume: level,
				muted: off
			});
		}
		let lastRepeat = null;
		let lastShuffle = null;
		let lastRows = "";
		function rows() {
			const items = queueItems();
			const part = items === null ? null : queueWindow(items);
			if (part === null) return;
			const json = JSON.stringify(part);
			if (json === lastRows) return;
			lastRows = json;
			post({
				type: "queue",
				...part
			});
		}
		function queue() {
			rows();
			const state = field(call(queueStore(), "getState").value, "queue");
			if (!isRecord(state)) return;
			const repeat = repeatOf(state["repeatMode"]);
			if (repeat !== null && repeat !== lastRepeat) {
				lastRepeat = repeat;
				post({
					type: "repeat",
					mode: repeat
				});
			}
			const shuffle = state["shuffleEnabled"] === true;
			if (shuffle !== lastShuffle) {
				lastShuffle = shuffle;
				post({
					type: "shuffle",
					on: shuffle
				});
			}
		}
		let queueTimer;
		function queueSoon() {
			window.clearTimeout(queueTimer);
			queueTimer = window.setTimeout(queue, 100);
		}
		function ad() {
			const showing = element.classList.contains("ad-showing") || element.classList.contains("ad-interrupting");
			if (showing === adShowing) return;
			adShowing = showing;
			post({
				type: "ad",
				on: showing
			});
			if (!showing) song();
		}
		const playback = (paused) => {
			post({
				type: "playback",
				paused,
				time: video.currentTime
			});
		};
		element.addEventListener("videodatachange", () => {
			song();
			queueSoon();
		});
		video.addEventListener("loadedmetadata", song);
		video.addEventListener("play", () => {
			playback(false);
		});
		video.addEventListener("pause", () => {
			playback(true);
		});
		video.addEventListener("seeked", () => {
			playback(video.paused);
		});
		video.addEventListener("timeupdate", () => {
			post({
				type: "time",
				time: video.currentTime
			});
		});
		video.addEventListener("volumechange", volume);
		video.addEventListener("waiting", () => {
			post({
				type: "buffering",
				on: true
			});
		});
		for (const name of [
			"playing",
			"pause",
			"seeked"
		]) video.addEventListener(name, () => {
			post({
				type: "buffering",
				on: false
			});
		});
		new MutationObserver(ad).observe(element, {
			attributes: true,
			attributeFilter: ["class"]
		});
		post({ type: "ready" });
		ad();
		song();
		volume();
		playback(video.paused);
		if (!requestDropped()) when(requestDropped, REQUEST_WAIT, () => void 0);
		when(() => isMethod(field(queueStore(), "subscribe")), QUEUE_WAIT, () => {
			call(queueStore(), "subscribe", queueSoon);
			queue();
		});
	}
	/** Watches for the page's player and reports from then on. */
	function startBridge(post) {
		const parts = () => {
			const element = player();
			const video = document.querySelector("video");
			return element !== null && video !== null && document.querySelector("ytmusic-app") !== null ? {
				element,
				video
			} : null;
		};
		when(() => parts() !== null, PLAYER_WAIT, () => {
			const found = parts();
			if (found !== null) attach(post, found.element, found.video);
		});
		return Object.freeze({ run });
	}
	// player/main.ts
	window.addEventListener("beforeunload", (event) => {
		event.stopImmediatePropagation();
	}, true);
	if (location.origin === "https://music.youtube.com" && window.top === window) {
		try {
			Object.defineProperty(window, "_lact", {
				get: () => Date.now(),
				set: () => void 0,
				configurable: false
			});
		} catch {}
		const internals = field(window, "__TAURI_INTERNALS__");
		const page = crypto.randomUUID();
		const post = (report) => {
			const sent = call(internals, "invoke", "player_report", { message: JSON.stringify({
				doc: page,
				report
			}) });
			if (sent.value instanceof Promise) sent.value.catch(() => void 0);
		};
		Object.defineProperty(window, "__rwBridge", {
			value: startBridge(post),
			writable: false,
			configurable: false
		});
	}
})();
