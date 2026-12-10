import { dirname, join, sep } from "node:path";
import { dshPath } from "@deepseek-ai/dsh-home-paths";
import Schema from "@deepseek-ai/schemastery";
import { credentialRef, resolveCredentialRef } from "@deepseek-ai/dsh-credentials";
import { createHash, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";

//#region src/pipeline/normalize.ts
const VN_OFFSET_MS = 420 * 60 * 1e3;
const CLUSTER_WINDOW_MS = 2880 * 60 * 1e3;
const FUTURE_DRIFT_MS = 1440 * 60 * 1e3;
const TRACKING_PARAMS = new Set([
	"fbclid",
	"gclid",
	"dclid",
	"msclkid",
	"mc_cid",
	"mc_eid",
	"ref",
	"ref_src",
	"spm",
	"yclid",
	"_hsenc",
	"_hsmi",
	"igshid"
]);
const STOP_WORDS = new Set([
	"và",
	"của",
	"cho",
	"với",
	"tại",
	"các",
	"những",
	"một",
	"được",
	"trong",
	"trên",
	"khi",
	"này",
	"đã",
	"đang",
	"sẽ",
	"từ",
	"về",
	"đến",
	"theo",
	"sau",
	"trước",
	"bị",
	"là",
	"có",
	"không",
	"nhiều",
	"người",
	"ngày",
	"tháng",
	"năm",
	"tin",
	"bài",
	"mới",
	"the",
	"and",
	"for",
	"with",
	"from",
	"that",
	"this",
	"into",
	"over",
	"after"
]);
const TIER1_PUBLISHERS = [
	"vnexpress",
	"tuoi tre",
	"tuổi trẻ",
	"thanh nien",
	"thanh niên",
	"vietnamplus",
	"dan tri",
	"dân trí",
	"lao dong",
	"lao động",
	"tien phong",
	"tiền phong",
	"vietnamnet",
	"chinh phu",
	"chính phủ",
	"vtv",
	"vov",
	"nhan dan",
	"nhân dân",
	"thong tan xa",
	"thông tấn xã"
];
const TIER2_PUBLISHERS = [
	"cafef",
	"cafebiz",
	"kien giang",
	"kiên giang",
	"dau tu",
	"đầu tư",
	"vneconomy",
	"xay dung",
	"xây dựng",
	"nguoi lao dong",
	"người lao động",
	"sai gon giai phong",
	"sài gòn giải phóng",
	"cong thuong",
	"công thương",
	"hai quan",
	"hải quan",
	"kinh te do thi",
	"kinh tế đô thị",
	"znews",
	"zing"
];
function pad2(n) {
	return String(n).padStart(2, "0");
}
/**
* Format a Date instance into Vietnam timezone (`Asia/Ho_Chi_Minh`, UTC+07:00).
*/
function toVietnamIso(date) {
	const shifted = new Date(date.getTime() + VN_OFFSET_MS);
	const y = shifted.getUTCFullYear();
	const m = pad2(shifted.getUTCMonth() + 1);
	const d = pad2(shifted.getUTCDate());
	const hh = pad2(shifted.getUTCHours());
	const mm = pad2(shifted.getUTCMinutes());
	const ss = pad2(shifted.getUTCSeconds());
	const dateStr = `${y}-${m}-${d}`;
	return {
		iso: `${dateStr}T${hh}:${mm}:${ss}+07:00`,
		date: dateStr
	};
}
function buildValidVietnamDate(year, month, day, hh, mm, ss) {
	if (month < 1 || month > 12 || day < 1 || day > 31) return null;
	if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return null;
	const iso = `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(day)}T${pad2(hh)}:${pad2(mm)}:${pad2(ss)}+07:00`;
	const candidate = new Date(iso);
	if (Number.isNaN(candidate.getTime())) return null;
	const shifted = new Date(candidate.getTime() + VN_OFFSET_MS);
	if (shifted.getUTCFullYear() !== year || shifted.getUTCMonth() + 1 !== month || shifted.getUTCDate() !== day) return null;
	return candidate;
}
function finalizeParsedDate(date, fallbackNow) {
	const vn = toVietnamIso(date);
	const isFarFuture = date.getTime() > fallbackNow.getTime() + FUTURE_DRIFT_MS;
	return {
		publishedAt: vn.iso,
		publishedDate: vn.date,
		dateUncertain: isFarFuture
	};
}
/**
* Parse a raw publication timestamp into `+07:00` ISO-8601 and `YYYY-MM-DD`.
* Sets `dateUncertain = true` whenever the source omitted or sent an unparseable timestamp,
* or when the parsed date is more than 24 hours in the future.
*/
function parsePublishedAt(raw, fallbackNow = /* @__PURE__ */ new Date()) {
	const makeFallback = () => {
		const fallback = toVietnamIso(fallbackNow);
		return {
			publishedAt: fallback.iso,
			publishedDate: fallback.date,
			dateUncertain: true
		};
	};
	if (raw && raw.trim().length > 0) {
		const trimmed = raw.trim();
		if (/^(?:\d{10}|\d{13})$/.test(trimmed)) {
			const ms = trimmed.length === 10 ? Number(trimmed) * 1e3 : Number(trimmed);
			const parsed = new Date(ms);
			if (!Number.isNaN(parsed.getTime())) return finalizeParsedDate(parsed, fallbackNow);
			return makeFallback();
		}
		const usAmPmMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)$/i.exec(trimmed);
		if (usAmPmMatch) {
			const month = Number(usAmPmMatch[1]);
			const day = Number(usAmPmMatch[2]);
			const year = Number(usAmPmMatch[3]);
			const hour12 = Number(usAmPmMatch[4]);
			const mm = Number(usAmPmMatch[5]);
			const ss = Number(usAmPmMatch[6] ?? 0);
			const meridiem = usAmPmMatch[7].toUpperCase();
			if (hour12 >= 1 && hour12 <= 12) {
				const candidate = buildValidVietnamDate(year, month, day, meridiem === "PM" ? hour12 === 12 ? 12 : hour12 + 12 : hour12 === 12 ? 0 : hour12, mm, ss);
				if (candidate) return finalizeParsedDate(candidate, fallbackNow);
			}
			return makeFallback();
		}
		const vnMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:[\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(trimmed);
		if (vnMatch) {
			const day = Number(vnMatch[1]);
			const month = Number(vnMatch[2]);
			const candidate = buildValidVietnamDate(Number(vnMatch[3]), month, day, Number(vnMatch[4] ?? 0), Number(vnMatch[5] ?? 0), Number(vnMatch[6] ?? 0));
			if (candidate) return finalizeParsedDate(candidate, fallbackNow);
			return makeFallback();
		}
		const naiveIsoMatch = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/.exec(trimmed);
		if (naiveIsoMatch) {
			const candidate = buildValidVietnamDate(Number(naiveIsoMatch[1]), Number(naiveIsoMatch[2]), Number(naiveIsoMatch[3]), Number(naiveIsoMatch[4] ?? 0), Number(naiveIsoMatch[5] ?? 0), Number(naiveIsoMatch[6] ?? 0));
			if (candidate) return finalizeParsedDate(candidate, fallbackNow);
			return makeFallback();
		}
		const normalizedTz = trimmed.replace(/\bICT$/i, "+0700");
		const hasExplicitTz = /(?:Z|[+-]\d{2}:?\d{2}|\b(?:GMT|UTC|EST|EDT|CST|CDT|MST|MDT|PST|PDT))$/i.test(normalizedTz);
		const direct = new Date(normalizedTz);
		if (!Number.isNaN(direct.getTime())) {
			if (hasExplicitTz) return finalizeParsedDate(direct, fallbackNow);
			const vnCandidate = /* @__PURE__ */ new Date(`${normalizedTz} +0700`);
			if (!Number.isNaN(vnCandidate.getTime())) return finalizeParsedDate(vnCandidate, fallbackNow);
			return finalizeParsedDate(direct, fallbackNow);
		}
	}
	return makeFallback();
}
/**
* Strip tracking parameters (`utm_*`, `fbclid`, `gclid`, ...), fragments, and trailing slashes.
*/
function canonicalizeUrl(rawUrl) {
	const trimmed = rawUrl.trim();
	try {
		const parsed = new URL(trimmed);
		parsed.hash = "";
		parsed.hostname = parsed.hostname.toLowerCase();
		const keys = [...parsed.searchParams.keys()];
		for (const key of keys) {
			const lower = key.toLowerCase();
			if (lower.startsWith("utm_") || TRACKING_PARAMS.has(lower)) parsed.searchParams.delete(key);
		}
		parsed.searchParams.sort();
		let pathname = parsed.pathname.replace(/\/+$/, "");
		if (pathname.length === 0) pathname = "/";
		parsed.pathname = pathname;
		return parsed.toString();
	} catch {
		return trimmed;
	}
}
function stableMentionId(source, canonicalUrl, nativeId) {
	if (nativeId && nativeId.trim().length > 0) return `${source}:${nativeId.trim().replace(/[^A-Za-z0-9_.:-]/g, "_").slice(0, 80)}`;
	return `${source}:${createHash("sha256").update(canonicalUrl).digest("hex").slice(0, 16)}`;
}
function inferPublisherTier(publisher, url) {
	const haystack = `${publisher} ${url ?? ""}`.toLowerCase();
	for (const name$1 of TIER1_PUBLISHERS) if (haystack.includes(name$1)) return 1;
	for (const name$1 of TIER2_PUBLISHERS) if (haystack.includes(name$1)) return 2;
	return 3;
}
function tokenizeTitle(title) {
	const cleaned = title.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/).filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
	return new Set(cleaned);
}
function titleOverlapScore(titleA, titleB) {
	const setA = tokenizeTitle(titleA);
	const setB = tokenizeTitle(titleB);
	if (setA.size < 3 || setB.size < 3) return 0;
	let intersection = 0;
	for (const token of setA) if (setB.has(token)) intersection += 1;
	const denom = setA.size + setB.size;
	return denom === 0 ? 0 : 2 * intersection / denom;
}
function makeClusterId(seed) {
	return `evt-${createHash("sha256").update(seed).digest("hex").slice(0, 10)}`;
}
/**
* Group articles whose titles have >= 0.72 Dice token overlap within a 48-hour window into one `eventClusterId`.
*/
function assignEventClusters(records, recentCandidates = [], threshold = .72) {
	const pool = [];
	for (const c of recentCandidates) {
		const ts = Date.parse(c.publishedAt);
		if (Number.isNaN(ts)) continue;
		pool.push({
			title: c.title,
			ts,
			clusterId: c.eventClusterId ?? makeClusterId(`${c.id}:${c.title}`)
		});
	}
	for (const record of records) {
		const ts = Date.parse(record.publishedAt);
		let matchedCluster = null;
		if (!Number.isNaN(ts)) for (const candidate of pool) {
			if (Math.abs(ts - candidate.ts) > CLUSTER_WINDOW_MS) continue;
			if (titleOverlapScore(record.title, candidate.title) >= threshold) {
				matchedCluster = candidate.clusterId;
				break;
			}
		}
		const clusterId = matchedCluster ?? record.eventClusterId ?? makeClusterId(`${record.publishedDate}:${record.title}`);
		record.eventClusterId = clusterId;
		if (!Number.isNaN(ts)) pool.push({
			title: record.title,
			ts,
			clusterId
		});
	}
	return records;
}
function normalizeMention(input, now = /* @__PURE__ */ new Date()) {
	const canonicalUrl = canonicalizeUrl(input.url);
	const id = stableMentionId(input.source, canonicalUrl, input.nativeId);
	const { publishedAt, publishedDate, dateUncertain } = parsePublishedAt(input.publishedAtRaw, now);
	const collectedAt = input.collectedAt ?? toVietnamIso(now).iso;
	const publisher = input.publisher.trim() || "Không rõ nguồn";
	const publisherTier = input.publisherTier ?? inferPublisherTier(publisher, canonicalUrl);
	return {
		id,
		source: input.source,
		channelType: input.channelType,
		publisher,
		publisherTier,
		url: input.url.trim(),
		canonicalUrl,
		title: input.title.trim() || "(Không có tiêu đề)",
		content: input.content.trim(),
		mediaType: input.mediaType ?? "none",
		mediaText: (input.mediaText ?? "").trim(),
		publishedAt,
		publishedDate,
		dateUncertain,
		collectedAt,
		readCount: input.readCount ?? null,
		engagementTotal: Math.max(0, Math.round(input.engagementTotal ?? 0)),
		metricSource: input.metricSource ?? "unavailable",
		analysisStatus: "pending",
		isRelevant: null,
		isOldRecycled: false,
		sentiment: null,
		crisisLevel: 0,
		topic: null,
		eventClusterId: null,
		summary: null
	};
}

//#endregion
//#region src/adapters/apify.ts
const DEFAULT_APIFY_ACTORS = ["apify~google-search-scraper"];
const APIFY_REQUEST_TIMEOUT_MS = 25e3;
function asString(value) {
	return typeof value === "string" ? value.trim() : "";
}
function asNumber(value) {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string") {
		const cleaned = value.replace(/[,\s_]+/g, "").trim();
		if (cleaned.length > 0) {
			const n = Number(cleaned);
			return Number.isFinite(n) ? n : 0;
		}
	}
	return 0;
}
function extractSubtitlesText(value) {
	if (typeof value === "string") return value.trim();
	if (Array.isArray(value)) {
		const parts = [];
		for (const entry of value) if (typeof entry === "string") {
			const trimmed = entry.trim();
			if (trimmed) parts.push(trimmed);
		} else if (entry && typeof entry === "object") {
			const text = asString(entry.text);
			if (text) parts.push(text);
		}
		return parts.join("\n");
	}
	return "";
}
function extractTimestampRaw(raw) {
	const str = asString(raw.publishedAt) || asString(raw.time) || asString(raw.createTimeISO) || asString(raw.date);
	if (str) return str;
	const ts = raw.timestamp;
	if (typeof ts === "number" && Number.isFinite(ts)) return String(ts);
	if (typeof ts === "string" && ts.trim().length > 0) return ts.trim();
	return null;
}
function normalizeActorId(actorId) {
	return actorId.trim().replace(/\//g, "~");
}
function inferHostPublisher(url, fallback) {
	try {
		return new URL(url).hostname.replace(/^www\./i, "") || fallback;
	} catch {
		return fallback;
	}
}
function mapGoogleSearchOrganicResults(raw, actorId) {
	const organic = raw.organicResults;
	if (!Array.isArray(organic)) return [];
	const results = [];
	for (const entry of organic) {
		if (!entry || typeof entry !== "object") continue;
		const row = entry;
		const url = asString(row.url ?? row.link);
		if (!url) continue;
		const title = asString(row.title) || url;
		const content = asString(row.description ?? row.snippet);
		const publisher = asString(row.siteName ?? row.source ?? row.displayedUrl) || inferHostPublisher(url, actorId);
		const publishedAtRaw = extractTimestampRaw(row);
		results.push({
			source: "apify",
			channelType: "press",
			publisher,
			url,
			title,
			content,
			mediaType: "none",
			mediaText: "",
			publishedAtRaw,
			readCount: null,
			engagementTotal: 0,
			metricSource: "unavailable"
		});
	}
	return results;
}
function mapSingleApifyItem(raw, actorId) {
	const url = asString(raw.url ?? raw.postUrl ?? raw.webVideoUrl ?? raw.link ?? raw.pageUrl);
	if (!url) return null;
	const title = asString(raw.title) || asString(raw.text).slice(0, 140) || asString(raw.caption).slice(0, 140) || asString(raw.description).slice(0, 140) || "(Bài đăng MXH)";
	const content = asString(raw.text) || asString(raw.description) || asString(raw.caption) || asString(raw.snippet);
	const transcript = asString(raw.transcript) || extractSubtitlesText(raw.subtitles) || asString(raw.ocrText) || asString(raw.imageCaption);
	const caption = asString(raw.caption);
	const mediaText = [transcript, caption && caption !== content ? caption : ""].filter(Boolean).join("\n");
	const hasVideo = Boolean(raw.videoUrl || raw.webVideoUrl || raw.isVideo || actorId.includes("tiktok") || actorId.includes("youtube"));
	const hasImage = Boolean(raw.imageUrl || Array.isArray(raw.images) && raw.images.length > 0);
	const mediaType = hasVideo && hasImage ? "mixed" : hasVideo ? "video" : hasImage ? "image" : "none";
	const likes = asNumber(raw.likes ?? raw.likesCount ?? raw.diggCount ?? raw.reactionsCount);
	const comments = asNumber(raw.comments ?? raw.commentsCount ?? raw.commentCount);
	const shares = asNumber(raw.shares ?? raw.sharesCount ?? raw.shareCount);
	const views = asNumber(raw.views ?? raw.viewCount ?? raw.playCount);
	const engagementTotal = Math.round(likes + comments + shares + views);
	const publisher = asString(raw.pageName) || asString(raw.authorName) || asString(raw.channelName) || asString(raw.authorMeta?.name) || asString(raw.source) || actorId;
	const publishedAtRaw = extractTimestampRaw(raw);
	const nativeId = asString(raw.id ?? raw.postId ?? raw.videoId) || void 0;
	const isPress = actorId.includes("news") || actorId.includes("google-search");
	return {
		nativeId,
		source: "apify",
		channelType: isPress ? "press" : "social",
		publisher,
		publisherTier: isPress ? void 0 : 3,
		url,
		title,
		content,
		mediaType,
		mediaText,
		publishedAtRaw,
		readCount: null,
		engagementTotal,
		metricSource: engagementTotal > 0 ? "social_engagement_proxy" : "unavailable"
	};
}
function mapApifyDatasetItems(raw, actorId) {
	if (Array.isArray(raw.organicResults)) return mapGoogleSearchOrganicResults(raw, actorId);
	const single = mapSingleApifyItem(raw, actorId);
	return single ? [single] : [];
}
function buildActorInputBody(normalizedActorId, keywords, perActorLimit) {
	if (normalizedActorId.includes("google-search")) return {
		queries: keywords.join("\n"),
		maxPagesPerQuery: 1,
		resultsPerPage: Math.min(100, perActorLimit)
	};
	return {
		searchQueries: keywords,
		keywords,
		maxItems: perActorLimit
	};
}
function passesExcludeKeywords(item, excludeKeywords) {
	if (excludeKeywords.length === 0) return true;
	const haystack = `${item.title} ${item.content} ${item.mediaText ?? ""}`.toLowerCase().normalize("NFC");
	for (const ex of excludeKeywords) {
		const needle = ex.trim().toLowerCase().normalize("NFC");
		if (needle.length > 0 && haystack.includes(needle)) return false;
	}
	return true;
}
var ApifyAdapter = class {
	source = "apify";
	constructor(ctx, config, fetchImpl = fetch) {
		this.ctx = ctx;
		this.config = config;
		this.fetchImpl = fetchImpl;
	}
	async fetch(req) {
		const token = await resolveCredentialRef(this.ctx, credentialRef(this.config.apifyTokenEnv));
		if (!token) return {
			source: this.source,
			items: [],
			skipped: true,
			warning: `Chưa cấu hình ${this.config.apifyTokenEnv}; đã bỏ qua nguồn Apify (vẫn chạy các nguồn khác).`
		};
		const actorIds = this.config.apifyActorIds.length > 0 ? this.config.apifyActorIds : [...DEFAULT_APIFY_ACTORS];
		const now = /* @__PURE__ */ new Date();
		const cutoffMs = now.getTime() - req.sinceHours * 3600 * 1e3;
		const exclude = req.excludeKeywords ?? [];
		const items = [];
		const warnings = [];
		const perActorLimit = Math.max(5, Math.ceil(req.limit / actorIds.length));
		for (const rawActorId of actorIds) {
			if (req.signal?.aborted) break;
			const actorId = normalizeActorId(rawActorId);
			const endpoint = `https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}/run-sync-get-dataset-items?limit=${perActorLimit}`;
			const timeoutController = new AbortController();
			const timer = setTimeout(() => timeoutController.abort(), APIFY_REQUEST_TIMEOUT_MS);
			const signal = req.signal ? AbortSignal.any([req.signal, timeoutController.signal]) : timeoutController.signal;
			try {
				const res = await this.fetchImpl(endpoint, {
					method: "POST",
					signal,
					headers: {
						authorization: `Bearer ${token}`,
						"content-type": "application/json"
					},
					body: JSON.stringify(buildActorInputBody(actorId, req.keywords, perActorLimit))
				});
				if (!res.ok) {
					warnings.push(`Apify actor ${actorId}: HTTP ${res.status}`);
					continue;
				}
				const payload = await res.json();
				if (!Array.isArray(payload)) continue;
				for (const row of payload) {
					if (!row || typeof row !== "object") continue;
					const mappedItems = mapApifyDatasetItems(row, actorId);
					for (const mapped of mappedItems) {
						if (!passesExcludeKeywords(mapped, exclude)) continue;
						if (mapped.publishedAtRaw) {
							const parsedDate = parsePublishedAt(mapped.publishedAtRaw, now);
							if (!parsedDate.dateUncertain) {
								const ts = Date.parse(parsedDate.publishedAt);
								if (!Number.isNaN(ts) && ts < cutoffMs) continue;
							}
						}
						items.push(mapped);
					}
				}
			} catch (error) {
				if (req.signal?.aborted) throw error;
				warnings.push(`Apify actor ${actorId}: ${error instanceof Error ? error.message : String(error)}`);
			} finally {
				clearTimeout(timer);
			}
		}
		return {
			source: this.source,
			items: items.slice(0, req.limit),
			...warnings.length > 0 ? { warning: warnings.join("; ") } : {}
		};
	}
};

//#endregion
//#region src/pipeline/media.ts
const HTML_ENTITIES = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: "\"",
	apos: "'",
	nbsp: " ",
	ndash: "–",
	mdash: "—",
	lsquo: "‘",
	rsquo: "’",
	ldquo: "“",
	rdquo: "”",
	hellip: "…",
	laquo: "«",
	raquo: "»",
	copy: "©",
	reg: "®",
	trade: "™",
	bull: "•",
	middot: "·",
	deg: "°",
	plusmn: "±",
	times: "×",
	divide: "÷",
	euro: "€",
	pound: "£",
	yen: "¥",
	cent: "¢",
	aacute: "á",
	Aacute: "Á",
	agrave: "à",
	Agrave: "À",
	acirc: "â",
	Acirc: "Â",
	atilde: "ã",
	Atilde: "Ã",
	eacute: "é",
	Eacute: "É",
	egrave: "è",
	Egrave: "È",
	ecirc: "ê",
	Ecirc: "Ê",
	iacute: "í",
	Iacute: "Í",
	igrave: "ì",
	Igrave: "Ì",
	icirc: "î",
	Icirc: "Î",
	oacute: "ó",
	Oacute: "Ó",
	ograve: "ò",
	Ograve: "Ò",
	ocirc: "ô",
	Ocirc: "Ô",
	otilde: "õ",
	Otilde: "Õ",
	uacute: "ú",
	Uacute: "Ú",
	ugrave: "ù",
	Ugrave: "Ù",
	ucirc: "û",
	Ucirc: "Û",
	yacute: "ý",
	Yacute: "Ý",
	ccedil: "ç",
	Ccedil: "Ç",
	ntilde: "ñ",
	Ntilde: "Ñ"
};
function isValidUnicodeCodePoint(code) {
	return Number.isFinite(code) && code >= 0 && code <= 1114111 && !(code >= 55296 && code <= 57343);
}
function decodeHtmlEntities(input) {
	return input.replace(/&(?:#x([0-9a-fA-F]+)|#(\d+)|([a-zA-Z]+));/g, (full, hex, dec, name$1) => {
		if (hex !== void 0) {
			const code = Number.parseInt(hex, 16);
			return isValidUnicodeCodePoint(code) ? String.fromCodePoint(code) : full;
		}
		if (dec !== void 0) {
			const code = Number.parseInt(dec, 10);
			return isValidUnicodeCodePoint(code) ? String.fromCodePoint(code) : full;
		}
		if (name$1 !== void 0) return HTML_ENTITIES[name$1] ?? HTML_ENTITIES[name$1.toLowerCase()] ?? full;
		return full;
	});
}
function stripHtmlTagsOnly(html) {
	return html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|iframe|header|footer|nav|aside)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1>/gi, " ").replace(/<(br|p|div|li|h[1-6]|tr|article|section)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, "\n").replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, " ").replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
}
function stripHtmlToText(html) {
	return decodeHtmlEntities(html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|iframe|header|footer|nav|aside)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1>/gi, " ").replace(/<(br|p|div|li|h[1-6]|tr|article|section)\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi, "\n").replace(/<(?:[^>"']|"[^"]*"|'[^']*')*>/g, " ")).replace(/\r\n/g, "\n").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
}
const MAX_ENRICHED_CHARS = 12e3;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const DEFAULT_FETCH_TIMEOUT_MS = 15e3;
const BLOCKED_HOSTNAMES = new Set([
	"localhost",
	"metadata.google.internal",
	"metadata.goog",
	"metadata",
	"instance-data"
]);
const ALLOWED_TEXT_MIME_TYPES = new Set([
	"",
	"text/html",
	"application/xhtml+xml",
	"text/plain"
]);
function isBlockedIpv4Octets(a, b) {
	if (a === 0) return true;
	if (a === 10) return true;
	if (a === 100 && b >= 64 && b <= 127) return true;
	if (a === 127) return true;
	if (a === 169 && b === 254) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a >= 224) return true;
	return false;
}
function parseIpv6Groups(raw) {
	let input = raw.split("%")[0].toLowerCase();
	const lastColon = input.lastIndexOf(":");
	if (lastColon !== -1 && input.slice(lastColon + 1).includes(".")) {
		const v4Parts = input.slice(lastColon + 1).split(".").map(Number);
		if (v4Parts.length !== 4 || v4Parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) return null;
		const hi = (v4Parts[0] << 8 | v4Parts[1]).toString(16);
		const lo = (v4Parts[2] << 8 | v4Parts[3]).toString(16);
		input = `${input.slice(0, lastColon + 1)}${hi}:${lo}`;
	}
	const halves = input.split("::");
	if (halves.length > 2) return null;
	const left = halves[0] ? halves[0].split(":") : [];
	const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
	const missing = 8 - (left.length + right.length);
	if (halves.length === 1 && missing !== 0) return null;
	if (halves.length === 2 && missing < 0) return null;
	const fullParts = halves.length === 2 ? [
		...left,
		...Array(missing).fill("0"),
		...right
	] : left;
	if (fullParts.length !== 8) return null;
	const groups = fullParts.map((part) => Number.parseInt(part, 16));
	if (groups.some((g) => Number.isNaN(g) || g < 0 || g > 65535)) return null;
	return groups;
}
function isBlockedIp(ip) {
	const clean = ip.trim().replace(/^\[|\]$/g, "").split("%")[0];
	const family = isIP(clean);
	if (family === 4) {
		const parts = clean.split(".").map(Number);
		if (parts.length !== 4) return true;
		return isBlockedIpv4Octets(parts[0], parts[1]);
	}
	if (family === 6) {
		const groups = parseIpv6Groups(clean);
		if (!groups) return true;
		if (groups.every((g) => g === 0)) return true;
		if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true;
		if ((groups[0] & 65024) === 64512) return true;
		if ((groups[0] & 65472) === 65152) return true;
		if ((groups[0] & 65280) === 65280) return true;
		if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 65535) return isBlockedIpv4Octets(groups[6] >> 8 & 255, groups[6] & 255);
		if (groups.slice(0, 6).every((g) => g === 0)) return isBlockedIpv4Octets(groups[6] >> 8 & 255, groups[6] & 255);
		if (groups[0] === 100 && groups[1] === 65435 && groups.slice(2, 6).every((g) => g === 0)) return isBlockedIpv4Octets(groups[6] >> 8 & 255, groups[6] & 255);
		return false;
	}
	return false;
}
/**
* Validate that a URL points to a public HTTP(S) host and does not target
* loopback, private networks, link-local, or cloud metadata addresses.
*/
async function assertSafePublicUrl(rawUrl, allowPrivateForLocalTest = false, options) {
	let parsed;
	try {
		parsed = new URL(rawUrl);
	} catch {
		throw new Error(`URL không hợp lệ: ${rawUrl}`);
	}
	if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error(`Giao thức URL không được phép (${parsed.protocol}); chỉ chấp nhận http: hoặc https:.`);
	if (allowPrivateForLocalTest) return parsed;
	const host = parsed.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
	if (!host) throw new Error(`URL thiếu hostname hợp lệ: ${rawUrl}`);
	if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) throw new Error(`Chặn truy cập địa chỉ nội bộ/metadata (SSRF): ${host}`);
	if (isIP(host) !== 0) {
		if (isBlockedIp(host)) throw new Error(`Chặn truy cập IP nội bộ/loopback/metadata (SSRF): ${host}`);
		return parsed;
	}
	if (!options?.skipDnsLookup) {
		let records;
		try {
			records = await lookup(host, { all: true });
		} catch (error) {
			throw new Error(`Không thể phân giải DNS cho ${host}: ${error instanceof Error ? error.message : String(error)}`);
		}
		if (records.length === 0) throw new Error(`Không tìm thấy bản ghi DNS cho ${host}.`);
		for (const record of records) if (isBlockedIp(record.address)) throw new Error(`Chặn truy cập ${host} vì phân giải tới IP nội bộ/metadata (${record.address}).`);
	}
	return parsed;
}
function isBinaryPayload(bytes) {
	if (bytes.length >= 4) {
		if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) return true;
		if (bytes[0] === 37 && bytes[1] === 80 && bytes[2] === 68 && bytes[3] === 70) return true;
		if (bytes[0] === 80 && bytes[1] === 75 && bytes[2] === 3 && bytes[3] === 4) return true;
		if (bytes[0] === 71 && bytes[1] === 73 && bytes[2] === 70 && bytes[3] === 56) return true;
	}
	if (bytes.length >= 3) {
		if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return true;
	}
	const sampleLen = Math.min(bytes.length, 512);
	for (let i = 0; i < sampleLen; i++) if (bytes[i] === 0) return true;
	return false;
}
async function readResponseBytesLimited(response, maxBytes = MAX_RESPONSE_BYTES) {
	const reader = response.body?.getReader();
	if (!reader) {
		const text = await response.text();
		const encoded = new TextEncoder().encode(text);
		if (encoded.byteLength > maxBytes) return {
			bytes: encoded.subarray(0, maxBytes),
			truncated: true
		};
		return {
			bytes: encoded,
			truncated: false
		};
	}
	const chunks = [];
	let total = 0;
	let truncated = false;
	try {
		while (true) {
			const { done, value } = await reader.read();
			if (done) break;
			if (!value || value.byteLength === 0) continue;
			const remaining = maxBytes - total;
			if (value.byteLength >= remaining) {
				chunks.push(value.subarray(0, remaining));
				total += remaining;
				if (value.byteLength > remaining) truncated = true;
				await reader.cancel().catch(() => void 0);
				break;
			}
			chunks.push(value);
			total += value.byteLength;
		}
	} finally {
		reader.releaseLock();
	}
	const merged = new Uint8Array(total);
	let offset = 0;
	for (const chunk of chunks) {
		merged.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return {
		bytes: merged,
		truncated
	};
}
function isGoogleNewsWrapperUrl(rawUrl) {
	try {
		const parsed = new URL(rawUrl);
		return parsed.hostname.toLowerCase() === "news.google.com" && (parsed.pathname.includes("/rss/articles/") || parsed.pathname.includes("/articles/"));
	} catch {
		return false;
	}
}
function assertNotGoogleNewsStub(url, text) {
	if (!isGoogleNewsWrapperUrl(url)) return;
	const normalized = text.trim();
	if (normalized.length < 80 || /^google\s*news$/i.test(normalized)) throw new Error("Link redirect của Google News chưa thể giải mã trực tiếp sang báo gốc; giữ nguyên nội dung tóm tắt từ RSS.");
}
/**
* Fetch clean full-text article content. Prefers `ctx.web.fetch` when mounted;
* falls back to direct HTTP fetch with SSRF validation, manual redirect checks,
* AbortSignal, body size cap, and HTML-to-text sanitization.
*/
async function enrichArticleContent(ctx, url, signal, fetchImpl = fetch) {
	const skipDnsLookup = fetchImpl !== fetch;
	await assertSafePublicUrl(url, false, { skipDnsLookup });
	const webService = ctx.get("web");
	if (webService) try {
		const result = await webService.fetch({ url }, signal);
		if (typeof result.statusCode === "number" && result.statusCode >= 400) throw new Error(`Không thể tải nội dung bài viết qua ctx.web: HTTP ${result.statusCode}`);
		const raw = result.body.kind === "html" ? stripHtmlToText(result.body.content) : result.body.content.trim();
		assertNotGoogleNewsStub(url, raw);
		const truncated = result.truncated || raw.length > MAX_ENRICHED_CHARS;
		return {
			text: raw.slice(0, MAX_ENRICHED_CHARS),
			via: "ctx.web",
			statusCode: result.statusCode,
			truncated
		};
	} catch (error) {
		if (signal?.aborted) throw error;
		if (error instanceof Error && error.message.includes("Google News")) throw error;
	}
	const timeoutController = new AbortController();
	const timer = setTimeout(() => timeoutController.abort(), DEFAULT_FETCH_TIMEOUT_MS);
	const combinedSignal = signal ? AbortSignal.any([signal, timeoutController.signal]) : timeoutController.signal;
	try {
		let currentUrl = url;
		let response;
		for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
			await assertSafePublicUrl(currentUrl, false, { skipDnsLookup });
			const res = await fetchImpl(currentUrl, {
				signal: combinedSignal,
				redirect: "manual",
				headers: {
					"user-agent": "Mozilla/5.0 (compatible; GAIP-SocialListening/0.1)",
					accept: "text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.8"
				}
			});
			if (res.status === 301 || res.status === 302 || res.status === 303 || res.status === 307 || res.status === 308) {
				if (hop === MAX_REDIRECTS) throw new Error(`Quá số lần chuyển hướng tối đa (${MAX_REDIRECTS}) khi tải bài viết.`);
				const location = res.headers.get("location");
				if (!location) throw new Error(`Phản hồi HTTP ${res.status} thiếu header Location.`);
				currentUrl = new URL(location, currentUrl).toString();
				await assertSafePublicUrl(currentUrl, false, { skipDnsLookup });
				continue;
			}
			response = res;
			break;
		}
		if (!response) throw new Error("Không nhận được phản hồi HTTP hợp lệ.");
		if (!response.ok) throw new Error(`Không thể tải nội dung bài viết: HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ""}`);
		const mime = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
		if (!ALLOWED_TEXT_MIME_TYPES.has(mime)) throw new Error(`Loại nội dung không được hỗ trợ để trích xuất văn bản: ${mime}`);
		const { bytes, truncated: bodyTruncated } = await readResponseBytesLimited(response, MAX_RESPONSE_BYTES);
		if (isBinaryPayload(bytes)) throw new Error("Phản hồi chứa dữ liệu nhị phân, không phải văn bản/HTML.");
		const rawBody = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
		const clean = mime === "text/plain" ? rawBody.trim() : stripHtmlToText(rawBody);
		assertNotGoogleNewsStub(currentUrl, clean);
		if (isGoogleNewsWrapperUrl(url) && isGoogleNewsWrapperUrl(currentUrl)) assertNotGoogleNewsStub(url, clean);
		const truncated = bodyTruncated || clean.length > MAX_ENRICHED_CHARS;
		return {
			text: clean.slice(0, MAX_ENRICHED_CHARS),
			via: "http_fetch",
			statusCode: response.status,
			truncated
		};
	} finally {
		clearTimeout(timer);
	}
}

//#endregion
//#region src/adapters/rss-news.ts
const DEFAULT_VN_RSS_FEEDS = [
	{
		name: "VnExpress",
		url: "https://vnexpress.net/rss/thoi-su.rss",
		tier: 1
	},
	{
		name: "VnExpress Kinh doanh",
		url: "https://vnexpress.net/rss/kinh-doanh.rss",
		tier: 1
	},
	{
		name: "VnExpress Du lịch",
		url: "https://vnexpress.net/rss/du-lich.rss",
		tier: 1
	},
	{
		name: "Tuổi Trẻ",
		url: "https://tuoitre.vn/rss/tin-moi-nhat.rss",
		tier: 1
	},
	{
		name: "Thanh Niên",
		url: "https://thanhnien.vn/rss/home.rss",
		tier: 1
	},
	{
		name: "Dân Trí",
		url: "https://dantri.com.vn/rss/home.rss",
		tier: 1
	},
	{
		name: "VietnamPlus",
		url: "https://www.vietnamplus.vn/rss/home.rss",
		tier: 1
	},
	{
		name: "Sài Gòn Giải Phóng",
		url: "https://www.sggp.org.vn/rss/home.rss",
		tier: 2
	}
];
const FEED_FETCH_TIMEOUT_MS = 4500;
function unwrapCdata(raw) {
	if (!raw.includes("<![CDATA[")) return {
		text: raw,
		hasCdata: false
	};
	return {
		text: raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, inner) => inner),
		hasCdata: true
	};
}
function extractTagRaw(block, tagNames) {
	for (const tag of tagNames) {
		const escaped = tag.replace(":", "\\:");
		const match = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i").exec(block);
		if (match?.[1] !== void 0) {
			const { text, hasCdata } = unwrapCdata(match[1]);
			return {
				text: text.trim(),
				hasCdata
			};
		}
	}
	return {
		text: "",
		hasCdata: false
	};
}
function extractTag(block, tagNames) {
	const { text } = extractTagRaw(block, tagNames);
	return text ? decodeHtmlEntities(text) : "";
}
function extractHtmlFieldText(block, tagNames) {
	const { text, hasCdata } = extractTagRaw(block, tagNames);
	if (!text) return "";
	if (!hasCdata && /&lt;\/?[a-zA-Z]/.test(text)) return stripHtmlTagsOnly(decodeHtmlEntities(text));
	return stripHtmlToText(text);
}
function extractAtomLink(block) {
	const linkTags = block.match(/<link\b(?:[^>"']|"[^"]*"|'[^']*')*\/?>/gi) ?? [];
	let alternateHref = "";
	let defaultHref = "";
	let fallbackHref = "";
	for (const tag of linkTags) {
		const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
		const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? "").trim();
		if (!href) continue;
		const relMatch = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
		const rel = (relMatch?.[1] ?? relMatch?.[2] ?? "").trim().toLowerCase();
		if (rel === "alternate" && !alternateHref) alternateHref = href;
		else if (!rel && !defaultHref) defaultHref = href;
		else if (!fallbackHref) fallbackHref = href;
	}
	const chosen = alternateHref || defaultHref || fallbackHref;
	if (chosen) return decodeHtmlEntities(chosen);
	return extractTag(block, ["link"]);
}
function parseFeedXml(xml, feedMeta) {
	const items = [];
	const rssItemRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
	let match;
	while ((match = rssItemRe.exec(xml)) !== null) {
		const block = match[1];
		const link = extractTag(block, ["link", "guid"]);
		if (!link) continue;
		const pubDate = extractTag(block, [
			"pubDate",
			"dc:date",
			"published",
			"updated"
		]);
		const sourceTag = extractTag(block, ["source"]);
		let title = extractHtmlFieldText(block, ["title"]);
		let publisher = sourceTag || feedMeta.name;
		if (feedMeta.isGoogleNews && title.includes(" - ")) {
			const idx = title.lastIndexOf(" - ");
			const suffix = title.slice(idx + 3).trim();
			if (suffix.length > 0) {
				if (!sourceTag) publisher = suffix;
				title = title.slice(0, idx).trim() || title;
			}
		}
		const tier = feedMeta.isGoogleNews ? inferPublisherTier(publisher, link) : feedMeta.tier ?? inferPublisherTier(publisher, link);
		items.push({
			source: "rss_news",
			channelType: "press",
			publisher,
			publisherTier: tier,
			url: link,
			title,
			content: extractHtmlFieldText(block, ["content:encoded", "description"]),
			publishedAtRaw: pubDate || null,
			readCount: null,
			engagementTotal: 0,
			metricSource: "unavailable"
		});
	}
	if (items.length === 0) {
		const atomEntryRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
		while ((match = atomEntryRe.exec(xml)) !== null) {
			const block = match[1];
			const title = extractHtmlFieldText(block, ["title"]);
			const link = extractAtomLink(block);
			if (!link) continue;
			const published = extractTag(block, ["published", "updated"]);
			const author = extractTag(block, ["name"]) || feedMeta.name;
			items.push({
				source: "rss_news",
				channelType: "press",
				publisher: author,
				publisherTier: feedMeta.tier ?? inferPublisherTier(author, link),
				url: link,
				title,
				content: extractHtmlFieldText(block, ["content", "summary"]),
				publishedAtRaw: published || null,
				readCount: null,
				engagementTotal: 0,
				metricSource: "unavailable"
			});
		}
	}
	return items;
}
function normalizeForMatch(text) {
	return text.toLowerCase().normalize("NFC");
}
function matchesKeywords(item, keywords, excludeKeywords) {
	const haystack = normalizeForMatch(`${item.title} ${item.content}`);
	for (const ex of excludeKeywords) {
		const needle = normalizeForMatch(ex.trim());
		if (needle.length > 0 && haystack.includes(needle)) return false;
	}
	if (keywords.length === 0) return true;
	return keywords.some((kw) => {
		const needle = normalizeForMatch(kw.trim());
		return needle.length > 0 && haystack.includes(needle);
	});
}
function buildGoogleNewsRssUrl(keyword) {
	return `https://news.google.com/rss/search?q=${encodeURIComponent(keyword.trim())}&hl=vi&gl=VN&ceid=VN:vi`;
}
var RssNewsAdapter = class {
	source = "rss_news";
	constructor(feeds = DEFAULT_VN_RSS_FEEDS, fetchImpl = fetch) {
		this.feeds = feeds;
		this.fetchImpl = fetchImpl;
	}
	async fetch(req) {
		const now = /* @__PURE__ */ new Date();
		const cutoffMs = now.getTime() - req.sinceHours * 3600 * 1e3;
		const collected = [];
		const warnings = [];
		const exclude = req.excludeKeywords ?? [];
		const tasks = [...this.feeds.map((f) => ({
			name: f.name,
			url: f.url,
			tier: f.tier,
			isGoogleNews: false
		})), ...req.keywords.slice(0, 6).map((kw) => ({
			name: "Google News VN",
			url: buildGoogleNewsRssUrl(kw),
			isGoogleNews: true
		}))];
		await Promise.all(tasks.map(async (task) => {
			if (req.signal?.aborted) return;
			const timeout = new AbortController();
			const timer = setTimeout(() => timeout.abort(), FEED_FETCH_TIMEOUT_MS);
			const signal = req.signal ? AbortSignal.any([req.signal, timeout.signal]) : timeout.signal;
			try {
				const res = await this.fetchImpl(task.url, {
					signal,
					headers: {
						"user-agent": "Mozilla/5.0 (compatible; GAIP-SocialListening/0.1)",
						accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8"
					}
				});
				if (!res.ok) {
					warnings.push(`${task.name}: HTTP ${res.status}`);
					return;
				}
				const parsed = parseFeedXml(await res.text(), task);
				for (const item of parsed) {
					if (!matchesKeywords(item, req.keywords, exclude)) continue;
					let publishedMs = -Infinity;
					if (item.publishedAtRaw) {
						const parsedDate = parsePublishedAt(item.publishedAtRaw, now);
						if (!parsedDate.dateUncertain) {
							const ts = Date.parse(parsedDate.publishedAt);
							if (!Number.isNaN(ts)) {
								if (ts < cutoffMs) continue;
								publishedMs = ts;
							}
						}
					}
					collected.push({
						item,
						publishedMs
					});
				}
			} catch (error) {
				if (req.signal?.aborted) throw error;
				warnings.push(`${task.name}: ${error instanceof Error ? error.message : String(error)}`);
			} finally {
				clearTimeout(timer);
			}
		}));
		collected.sort((a, b) => b.publishedMs - a.publishedMs);
		return {
			source: this.source,
			items: collected.slice(0, req.limit).map((entry) => entry.item),
			...warnings.length > 0 ? { warning: warnings.slice(0, 5).join("; ") } : {}
		};
	}
};

//#endregion
//#region src/adapters/smcc.ts
const SMCC_REQUEST_TIMEOUT_MS = 15e3;
/**
* SMCC.vn adapter scaffold (Phase 2 ready).
* Reads `SMCC_API_KEY` via `resolveCredentialRef` and `smccBaseUrl` from plugin config.
*/
var SmccAdapter = class {
	source = "smcc";
	constructor(ctx, config, fetchImpl = fetch) {
		this.ctx = ctx;
		this.config = config;
		this.fetchImpl = fetchImpl;
	}
	async fetch(req) {
		const apiKey = await resolveCredentialRef(this.ctx, credentialRef(this.config.smccKeyEnv));
		if (!apiKey) return {
			source: this.source,
			items: [],
			skipped: true,
			warning: `Chưa cấu hình ${this.config.smccKeyEnv}; nguồn SMCC.vn đang ở trạng thái chờ kích hoạt.`
		};
		if (!this.config.smccBaseUrl?.trim()) return {
			source: this.source,
			items: [],
			skipped: true,
			warning: "Chưa cấu hình smccBaseUrl trong cấu hình plugin; bỏ qua SMCC.vn."
		};
		const timeoutController = new AbortController();
		const timer = setTimeout(() => timeoutController.abort(), SMCC_REQUEST_TIMEOUT_MS);
		const signal = req.signal ? AbortSignal.any([req.signal, timeoutController.signal]) : timeoutController.signal;
		try {
			const base = this.config.smccBaseUrl.trim().replace(/\/+$/, "");
			const url = new URL(`${base}/v1/mentions/search`);
			const res = await this.fetchImpl(url.toString(), {
				method: "POST",
				signal,
				headers: {
					authorization: `Bearer ${apiKey}`,
					"content-type": "application/json"
				},
				body: JSON.stringify({
					keywords: req.keywords,
					excludeKeywords: req.excludeKeywords ?? [],
					sinceHours: req.sinceHours,
					limit: req.limit
				})
			});
			if (!res.ok) return {
				source: this.source,
				items: [],
				skipped: false,
				warning: `SMCC.vn API trả về HTTP ${res.status}.`
			};
			const payload = await res.json();
			const rows = payload && Array.isArray(payload.items) ? payload.items : [];
			const items = [];
			for (const row of rows) {
				if (!row || typeof row !== "object") continue;
				const link = typeof row.url === "string" ? row.url : "";
				if (!link) continue;
				const readCount = typeof row.readCount === "number" ? row.readCount : typeof row.views === "number" ? row.views : null;
				const engagement = typeof row.engagementTotal === "number" ? row.engagementTotal : 0;
				items.push({
					nativeId: typeof row.id === "string" ? row.id : void 0,
					source: this.source,
					channelType: row.channelType === "social" ? "social" : "press",
					publisher: typeof row.publisher === "string" ? row.publisher : "SMCC.vn",
					url: link,
					title: typeof row.title === "string" ? row.title : "(Không có tiêu đề)",
					content: typeof row.content === "string" ? row.content : "",
					publishedAtRaw: typeof row.publishedAt === "string" ? row.publishedAt : null,
					readCount,
					engagementTotal: engagement,
					metricSource: readCount !== null ? "smcc_views" : engagement > 0 ? "social_engagement_proxy" : "unavailable"
				});
			}
			return {
				source: this.source,
				items: items.slice(0, req.limit)
			};
		} catch (error) {
			if (req.signal?.aborted) throw error;
			return {
				source: this.source,
				items: [],
				skipped: false,
				warning: `SMCC.vn lỗi kết nối/phản hồi: ${error instanceof Error ? error.message : String(error)}`
			};
		} finally {
			clearTimeout(timer);
		}
	}
};

//#endregion
//#region src/adapters/socialheat.ts
const SOCIALHEAT_REQUEST_TIMEOUT_MS = 15e3;
/**
* SocialHeat adapter scaffold (Phase 2 ready).
* Reads `SOCIALHEAT_API_KEY` via `resolveCredentialRef` and `socialheatBaseUrl` from plugin config.
*/
var SocialHeatAdapter = class {
	source = "socialheat";
	constructor(ctx, config, fetchImpl = fetch) {
		this.ctx = ctx;
		this.config = config;
		this.fetchImpl = fetchImpl;
	}
	async fetch(req) {
		const apiKey = await resolveCredentialRef(this.ctx, credentialRef(this.config.socialheatKeyEnv));
		if (!apiKey) return {
			source: this.source,
			items: [],
			skipped: true,
			warning: `Chưa cấu hình ${this.config.socialheatKeyEnv}; nguồn SocialHeat đang ở trạng thái chờ kích hoạt.`
		};
		if (!this.config.socialheatBaseUrl?.trim()) return {
			source: this.source,
			items: [],
			skipped: true,
			warning: "Chưa cấu hình socialheatBaseUrl trong cấu hình plugin; bỏ qua SocialHeat."
		};
		const timeoutController = new AbortController();
		const timer = setTimeout(() => timeoutController.abort(), SOCIALHEAT_REQUEST_TIMEOUT_MS);
		const signal = req.signal ? AbortSignal.any([req.signal, timeoutController.signal]) : timeoutController.signal;
		try {
			const base = this.config.socialheatBaseUrl.trim().replace(/\/+$/, "");
			const url = new URL(`${base}/v1/mentions/search`);
			const res = await this.fetchImpl(url.toString(), {
				method: "POST",
				signal,
				headers: {
					authorization: `Bearer ${apiKey}`,
					"content-type": "application/json"
				},
				body: JSON.stringify({
					keywords: req.keywords,
					excludeKeywords: req.excludeKeywords ?? [],
					sinceHours: req.sinceHours,
					limit: req.limit
				})
			});
			if (!res.ok) return {
				source: this.source,
				items: [],
				skipped: false,
				warning: `SocialHeat API trả về HTTP ${res.status}.`
			};
			const payload = await res.json();
			const rows = payload && Array.isArray(payload.items) ? payload.items : [];
			const items = [];
			for (const row of rows) {
				if (!row || typeof row !== "object") continue;
				const link = typeof row.url === "string" ? row.url : "";
				if (!link) continue;
				const reach = typeof row.reach === "number" ? row.reach : typeof row.readCount === "number" ? row.readCount : null;
				const engagement = typeof row.engagementTotal === "number" ? row.engagementTotal : 0;
				items.push({
					nativeId: typeof row.id === "string" ? row.id : void 0,
					source: this.source,
					channelType: row.channelType === "press" ? "press" : "social",
					publisher: typeof row.publisher === "string" ? row.publisher : "SocialHeat",
					url: link,
					title: typeof row.title === "string" ? row.title : "(Không có tiêu đề)",
					content: typeof row.content === "string" ? row.content : "",
					publishedAtRaw: typeof row.publishedAt === "string" ? row.publishedAt : null,
					readCount: reach,
					engagementTotal: engagement,
					metricSource: reach !== null ? "socialheat_reach" : engagement > 0 ? "social_engagement_proxy" : "unavailable"
				});
			}
			return {
				source: this.source,
				items: items.slice(0, req.limit)
			};
		} catch (error) {
			if (req.signal?.aborted) throw error;
			return {
				source: this.source,
				items: [],
				skipped: false,
				warning: `SocialHeat lỗi kết nối/phản hồi: ${error instanceof Error ? error.message : String(error)}`
			};
		} finally {
			clearTimeout(timer);
		}
	}
};

//#endregion
//#region src/pipeline/crisis-math.ts
function sanitizeNonNegative(value) {
	return Number.isFinite(value) ? Math.max(0, value) : 0;
}
/**
* Deterministic crisis scoring (0 LLM tokens): computes negative ratio, volume spike
* multiplier against baseline, and preliminary crisis level (0–3).
*/
function evaluateCrisisMetrics(input) {
	const totalCount = sanitizeNonNegative(input.totalCount);
	const negativeCount = Math.min(sanitizeNonNegative(input.negativeCount), totalCount);
	const currentWindowCount = sanitizeNonNegative(input.currentWindowCount);
	const baselineWindowAvg = sanitizeNonNegative(input.baselineWindowAvg);
	const negativeThreshold = Number.isFinite(input.negativeThreshold) ? Math.min(1, Math.max(0, input.negativeThreshold)) : .35;
	const spikeMultiplier = Number.isFinite(input.spikeMultiplier) ? Math.max(0, input.spikeMultiplier) : 2.5;
	const highRiskHits = sanitizeNonNegative(input.highRiskKeywordHits ?? 0);
	const negativeRatio = totalCount > 0 ? Number((negativeCount / totalCount).toFixed(4)) : 0;
	const baseline = Math.max(1, baselineWindowAvg);
	const spikeRatio = Number((currentWindowCount / baseline).toFixed(2));
	const reasons = [];
	let level = 0;
	const negativeBreached = totalCount >= 3 && negativeRatio >= negativeThreshold;
	const spikeBreached = currentWindowCount >= 5 && spikeRatio >= spikeMultiplier;
	if (negativeBreached) reasons.push(`Tỷ lệ tiêu cực ${(negativeRatio * 100).toFixed(1)}% vượt ngưỡng ${(negativeThreshold * 100).toFixed(0)}%.`);
	if (spikeBreached) reasons.push(`Tốc độ tin tăng ${spikeRatio}x so với trung bình nền (${currentWindowCount} so với ${baseline.toFixed(1)}).`);
	if (highRiskHits > 0) reasons.push(`Phát hiện ${highRiskHits} bài chứa dấu hiệu rủi ro cao.`);
	if (negativeBreached && spikeBreached || highRiskHits >= 3) level = 3;
	else if (negativeBreached || spikeBreached || highRiskHits >= 1) level = 2;
	else if (negativeCount > 0 || spikeRatio >= 1.5) level = 1;
	return {
		negativeRatio,
		spikeRatio,
		preliminaryLevel: level,
		shouldAlert: level >= 2,
		reasons
	};
}
const HIGH_RISK_VI_TERMS = [
	"khủng hoảng",
	"tẩy chay",
	"chặt chém",
	"lừa đảo",
	"ô nhiễm nghiêm trọng",
	"đình trệ",
	"sai phạm",
	"thanh tra",
	"khiếu kiện",
	"sự cố nghiêm trọng",
	"ngừng thi công"
];
function countHighRiskHits(texts) {
	let hits = 0;
	for (const text of texts) {
		const lower = text.toLowerCase();
		if (HIGH_RISK_VI_TERMS.some((term) => lower.includes(term))) hits += 1;
	}
	return hits;
}

//#endregion
//#region src/tools/send-alert.ts
const WEBHOOK_TIMEOUT_MS = 1e4;
const TEAMS_WORKFLOW_URL_RE = /logic\.azure\.com|powerplatform\.com|environment\.api\.powerplatform/i;
function buildAlertDedupKey(clusterId, level, dateStr) {
	return createHash("sha256").update(`${clusterId}:${level}:${dateStr}`).digest("hex").slice(0, 16);
}
function isWebhookDeliveredChannel(channel) {
	return channel === "webhook" || channel === "in_app+webhook";
}
function findBlockingAlert(alerts, clusterId, level, dateStr, requireWebhookDelivery) {
	for (const alert of alerts) {
		if (alert.clusterId !== clusterId) continue;
		if (!alert.sentAt.startsWith(dateStr)) continue;
		if (alert.level < level) continue;
		if (requireWebhookDelivery && !isWebhookDeliveredChannel(alert.channel)) continue;
		return alert;
	}
}
function buildWebhookPayload(webhookUrl, data) {
	const basePayload = {
		text: data.formattedText,
		title: data.headline,
		level: data.level,
		clusterId: data.clusterId,
		alertId: data.alertId,
		summary: data.summary,
		recommendedAction: data.recommendedAction,
		sentAt: data.sentAt,
		mentions: data.mentions
	};
	if (TEAMS_WORKFLOW_URL_RE.test(webhookUrl)) return {
		...basePayload,
		type: "message",
		attachments: [{
			contentType: "application/vnd.microsoft.card.adaptive",
			contentUrl: null,
			content: {
				$schema: "http://adaptivecards.io/schemas/adaptive-card.json",
				type: "AdaptiveCard",
				version: "1.4",
				body: [{
					type: "TextBlock",
					size: "Medium",
					weight: "Bolder",
					text: data.headline,
					wrap: true
				}, {
					type: "TextBlock",
					text: data.formattedText,
					wrap: true
				}]
			}
		}]
	};
	return basePayload;
}
function createSendAlertTool(runtime) {
	return defineTool({
		name: "listening_send_alert",
		description: "Ghi nhận cảnh báo khủng hoảng truyền thông trong GenAI Platform và tùy chọn gửi ra Webhook (Slack/Teams/Zalo/nội bộ qua CRISIS_WEBHOOK_URL), có chống gửi trùng theo alert_history và hỗ trợ dryRun.",
		environment: "independent",
		timeoutMs: 2e4,
		parameters: {
			level: {
				type: "integer",
				enum: [
					1,
					2,
					3
				],
				required: true,
				description: "Mức độ cảnh báo: 1 (Lưu ý), 2 (Cảnh báo sớm), 3 (Khủng hoảng khẩn cấp)."
			},
			title: {
				type: "string",
				required: true,
				description: "Tiêu đề ngắn gọn của cảnh báo."
			},
			summary: {
				type: "string",
				required: true,
				description: "Tóm tắt diễn biến sự vụ (2–4 câu)."
			},
			mentionIds: {
				type: "array",
				items: { type: "string" },
				required: true,
				description: "Danh sách ID bài viết liên quan trong SQLite."
			},
			clusterId: {
				type: "string",
				description: "Mã cụm sự kiện để chống gửi trùng. Mặc định suy ra từ bài viết đầu tiên hoặc tiêu đề."
			},
			recommendedAction: {
				type: "string",
				description: "Đề xuất hành động hoặc thông điệp phản hồi nhanh cho đội Marcom."
			},
			dryRun: {
				type: "boolean",
				description: "Nếu true, chỉ xem trước nội dung cảnh báo mà không ghi log hay gọi webhook."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					alertId: {
						type: "string",
						required: true
					},
					status: {
						type: "string",
						enum: [
							"sent",
							"duplicate_suppressed",
							"dry_run"
						],
						required: true
					},
					channel: {
						type: "string",
						required: true
					},
					webhookDelivered: {
						type: "boolean",
						required: true
					},
					dedupKey: {
						type: "string",
						required: true
					},
					message: {
						type: "string",
						required: true
					}
				}
			},
			render(_args, value) {
				return [{
					type: "text",
					text: `[${value.status}] Cảnh báo ${value.alertId} (kênh: ${value.channel}, webhook: ${value.webhookDelivered ? "đã gửi" : "chưa gửi"}): ${value.message}`
				}];
			},
			presentationMeta(args, value) {
				return {
					kind: "send_alert",
					alertId: value.alertId,
					status: value.status,
					level: args.level,
					title: args.title,
					channel: value.channel,
					webhookDelivered: value.webhookDelivered
				};
			}
		},
		async execute(args, exec) {
			exec.signal.throwIfAborted();
			const title = args.title.trim();
			const summary = args.summary.trim();
			if (title.length === 0) throw new Error("Tiêu đề cảnh báo (title) không được rỗng.");
			if (summary.length === 0) throw new Error("Tóm tắt cảnh báo (summary) không được rỗng.");
			const vn = toVietnamIso(/* @__PURE__ */ new Date());
			const mentions = runtime.repo.getByIds(args.mentionIds);
			const clusterId = args.clusterId?.trim() || mentions[0]?.eventClusterId || createHash("sha256").update(title.toLowerCase()).digest("hex").slice(0, 10);
			const level = args.level;
			const dedupKey = buildAlertDedupKey(clusterId, level, vn.date);
			const webhookUrl = await resolveCredentialRef(runtime.ctx, credentialRef(runtime.config.webhookUrlEnv));
			exec.signal.throwIfAborted();
			if (!args.dryRun) {
				const existing = findBlockingAlert(runtime.watchlists.listAlerts(), clusterId, level, vn.date, Boolean(webhookUrl));
				if (existing) {
					const reason = existing.level > level ? `Sự vụ (${clusterId}) đã được cảnh báo ở mức cao hơn (Cấp ${existing.level}) lúc ${existing.sentAt}; đã chặn gửi hạ cấp (Cấp ${level}).` : `Sự vụ (${clusterId}) mức Cấp ${level} đã được cảnh báo lúc ${existing.sentAt}; đã chặn gửi trùng.`;
					return {
						alertId: existing.alertId,
						status: "duplicate_suppressed",
						channel: existing.channel,
						webhookDelivered: false,
						dedupKey,
						message: reason
					};
				}
			}
			const headline = `[${level === 3 ? "KHẨN CẤP (CẤP 3)" : level === 2 ? "CẢNH BÁO SỚM (CẤP 2)" : "LƯU Ý (CẤP 1)"}] ${title}`;
			const topLinks = mentions.slice(0, 5).map((m) => `- ${m.title} (${m.publisher}): ${m.url}`).join("\n");
			const formattedText = [
				headline,
				`Thời gian: ${vn.iso}`,
				`Tóm tắt: ${summary}`,
				args.recommendedAction ? `Đề xuất xử lý: ${args.recommendedAction}` : "",
				topLinks ? `Nguồn tiêu biểu:\n${topLinks}` : ""
			].filter(Boolean).join("\n");
			const alertId = `alt-${randomUUID().slice(0, 8)}`;
			if (args.dryRun) return {
				alertId,
				status: "dry_run",
				channel: webhookUrl ? "in_app+webhook" : "in_app",
				webhookDelivered: false,
				dedupKey,
				message: `Chế độ xem trước (dryRun). Nội dung sẽ gửi:\n${formattedText}`
			};
			let webhookDelivered = false;
			let webhookWarning = "";
			if (webhookUrl) {
				const timeoutController = new AbortController();
				const timer = setTimeout(() => timeoutController.abort(), WEBHOOK_TIMEOUT_MS);
				const combinedSignal = AbortSignal.any([exec.signal, timeoutController.signal]);
				try {
					const payload = buildWebhookPayload(webhookUrl, {
						formattedText,
						headline,
						level,
						clusterId,
						alertId,
						summary,
						recommendedAction: args.recommendedAction ?? null,
						sentAt: vn.iso,
						mentions: mentions.slice(0, 5).map((m) => ({
							id: m.id,
							title: m.title,
							publisher: m.publisher,
							publishedDate: m.publishedDate,
							url: m.url
						}))
					});
					const res = await runtime.fetchImpl(webhookUrl, {
						method: "POST",
						signal: combinedSignal,
						headers: { "content-type": "application/json" },
						body: JSON.stringify(payload)
					});
					if (res.ok) webhookDelivered = true;
					else webhookWarning = ` Webhook trả về HTTP ${res.status}.`;
				} catch (error) {
					if (exec.signal.aborted) throw error;
					if (timeoutController.signal.aborted) webhookWarning = ` Gửi webhook quá thời gian chờ (${WEBHOOK_TIMEOUT_MS / 1e3}s).`;
					else webhookWarning = ` Gửi webhook thất bại: ${error instanceof Error ? error.message : String(error)}.`;
				} finally {
					clearTimeout(timer);
				}
			}
			exec.signal.throwIfAborted();
			const channel = webhookDelivered ? "in_app+webhook" : "in_app";
			const record = {
				alertId,
				clusterId,
				level,
				title,
				summary,
				sentAt: vn.iso,
				channel,
				dedupKey,
				mentionIds: args.mentionIds
			};
			await runtime.watchlists.recordAlert(record);
			return {
				alertId,
				status: "sent",
				channel,
				webhookDelivered,
				dedupKey,
				message: webhookDelivered ? `Đã ghi nhận cảnh báo trong GenAI Platform và gửi webhook thành công.` : `Đã ghi nhận cảnh báo trong GenAI Platform.${webhookUrl ? webhookWarning : " (Chưa cấu hình CRISIS_WEBHOOK_URL.)"}`
			};
		}
	});
}

//#endregion
//#region src/scheduler/poller.ts
/**
* Execute one deterministic background polling cycle (0 LLM tokens).
* Only dispatches an alert when crisis math breaches configured thresholds.
*/
async function runPollerCycle(runtime, signal) {
	const watchlists = runtime.watchlists.listWatchlists().filter((w) => w.enabled);
	if (watchlists.length === 0) return {
		fetched: 0,
		inserted: 0,
		preliminaryLevel: 0,
		alertSent: false
	};
	const kwSet = /* @__PURE__ */ new Set();
	const exSet = /* @__PURE__ */ new Set();
	const srcSet = /* @__PURE__ */ new Set();
	for (const wl of watchlists) {
		for (const k of wl.keywords) kwSet.add(k);
		for (const e of wl.excludeKeywords) exSet.add(e);
		for (const s of wl.sources) srcSet.add(s);
	}
	const rawItems = [];
	for (const source of srcSet) {
		if (signal.aborted) break;
		const adapter = runtime.adapters[source];
		if (!adapter) continue;
		try {
			const res = await adapter.fetch({
				keywords: [...kwSet],
				excludeKeywords: [...exSet],
				sinceHours: 6,
				limit: 50,
				signal
			});
			rawItems.push(...res.items);
		} catch (error) {
			if (signal.aborted) throw error;
			runtime.ctx.logger.warn(`gaip-social-listening poller adapter '${source}' failed:`, error);
		}
	}
	const now = /* @__PURE__ */ new Date();
	const normalized = rawItems.map((item) => normalizeMention(item, now));
	const window48h = toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 48 * 3600 * 1e3)).iso;
	assignEventClusters(normalized, runtime.repo.findRecentForClustering(window48h, 200));
	const summary = runtime.repo.upsertMany(normalized);
	const currentFrom = toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 6 * 3600 * 1e3)).iso;
	const currentTo = toVietnamIso(now).iso;
	const baselineFrom = toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 78 * 3600 * 1e3)).iso;
	const currentCount = runtime.repo.countByPublishedWindow(currentFrom, currentTo);
	const baselineWindowAvg = runtime.repo.countByPublishedWindow(baselineFrom, currentFrom) / 12;
	const recentQuery = runtime.repo.query({
		dateFrom: toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 24 * 3600 * 1e3)).date,
		dateTo: toVietnamIso(now).date,
		limit: 100
	});
	const highRiskHits = countHighRiskHits(normalized.map((m) => `${m.title} ${m.content}`));
	const negativeThresholds = watchlists.map((w) => w.crisisNegativeRatio).filter((v) => typeof v === "number" && Number.isFinite(v));
	const spikeMultipliers = watchlists.map((w) => w.crisisSpikeMultiplier).filter((v) => typeof v === "number" && Number.isFinite(v));
	const effectiveNegativeThreshold = negativeThresholds.length > 0 ? Math.min(...negativeThresholds) : runtime.config.crisisNegativeThreshold;
	const effectiveSpikeMultiplier = spikeMultipliers.length > 0 ? Math.min(...spikeMultipliers) : runtime.config.crisisSpikeMultiplier;
	const metrics = evaluateCrisisMetrics({
		totalCount: recentQuery.stats.totalMatched,
		negativeCount: recentQuery.stats.negative,
		currentWindowCount: currentCount,
		baselineWindowAvg,
		negativeThreshold: effectiveNegativeThreshold,
		spikeMultiplier: effectiveSpikeMultiplier,
		highRiskKeywordHits: highRiskHits
	});
	let alertSent = false;
	if (metrics.shouldAlert && normalized.length > 0) {
		const vn = toVietnamIso(now);
		const clusterId = `poller-${createHash("sha256").update(`${vn.date}:${metrics.preliminaryLevel}`).digest("hex").slice(0, 8)}`;
		const dedupKey = buildAlertDedupKey(clusterId, metrics.preliminaryLevel, vn.date);
		if (!runtime.watchlists.findAlertByDedupKey(dedupKey)) {
			const title = `Phát hiện biến động dư luận bất thường (Cấp ${metrics.preliminaryLevel})`;
			const summaryText = metrics.reasons.join(" ");
			const webhookUrl = await resolveCredentialRef(runtime.ctx, credentialRef(runtime.config.webhookUrlEnv));
			let delivered = false;
			if (webhookUrl) {
				const timeoutController = new AbortController();
				const timer = setTimeout(() => timeoutController.abort(), 1e4);
				const combinedSignal = AbortSignal.any([signal, timeoutController.signal]);
				try {
					delivered = (await runtime.fetchImpl(webhookUrl, {
						method: "POST",
						signal: combinedSignal,
						headers: { "content-type": "application/json" },
						body: JSON.stringify({
							text: `[CẢNH BÁO TỰ ĐỘNG - CẤP ${metrics.preliminaryLevel}] ${title}\n${summaryText}`,
							title,
							level: metrics.preliminaryLevel,
							summary: summaryText,
							sentAt: vn.iso
						})
					})).ok;
				} catch {
					delivered = false;
				} finally {
					clearTimeout(timer);
				}
			}
			const channel = delivered ? "in_app+webhook" : "in_app";
			const alert = {
				alertId: `alt-${randomUUID().slice(0, 8)}`,
				clusterId,
				level: metrics.preliminaryLevel,
				title,
				summary: summaryText,
				sentAt: vn.iso,
				channel,
				dedupKey,
				mentionIds: normalized.slice(0, 5).map((m) => m.id)
			};
			await runtime.watchlists.recordAlert(alert);
			alertSent = true;
		}
	}
	return {
		fetched: rawItems.length,
		inserted: summary.inserted,
		preliminaryLevel: metrics.preliminaryLevel,
		alertSent
	};
}
/**
* Start a lightweight background polling loop inside `ctx.effect()` that cleanly
* aborts and clears its interval when the plugin unloads.
*/
function startBackgroundPoller(runtime) {
	if (!runtime.config.enableBackgroundPoller) return;
	const intervalMs = Math.max(1, runtime.config.pollIntervalMinutes) * 60 * 1e3;
	runtime.ctx.effect(() => {
		const controller = new AbortController();
		let running = false;
		const tick = () => {
			if (running || controller.signal.aborted) return;
			running = true;
			runPollerCycle(runtime, controller.signal).catch((error) => {
				if (!controller.signal.aborted) runtime.ctx.logger.warn("gaip-social-listening poller error:", error);
			}).finally(() => {
				running = false;
			});
		};
		const timer = setInterval(tick, intervalMs);
		if (typeof timer.unref === "function") timer.unref();
		return () => {
			controller.abort();
			clearInterval(timer);
		};
	}, "gaip-social-listening: background poller");
}

//#endregion
//#region src/skills-provider.ts
const BUNDLED_SKILL_NAMES = ["social-crisis-triage", "daily-leadership-brief"];
const PROVIDER_NAME = "gaip-social-listening";
const BUNDLED_SKILL_RANK = 600;
function stripMatchingQuotes(value) {
	if (value.startsWith("\"") && value.endsWith("\"") && value.length >= 2 || value.startsWith("'") && value.endsWith("'") && value.length >= 2) return value.slice(1, -1);
	return value;
}
function parseYamlFrontmatter(frontmatter) {
	const lines = frontmatter.split(/\r?\n/);
	let name$1;
	let description = "";
	for (let i = 0; i < lines.length; i += 1) {
		const line = lines[i] ?? "";
		const nameMatch = /^name:\s*(.+)$/.exec(line);
		if (nameMatch?.[1]) {
			const parsedName = stripMatchingQuotes(nameMatch[1].trim()).trim();
			if (parsedName) name$1 = parsedName;
			continue;
		}
		const descMatch = /^description:\s*(.*)$/.exec(line);
		if (!descMatch) continue;
		const rest = (descMatch[1] ?? "").trim();
		const blockMatch = /^([>|])([+-])?\d*$/.exec(rest);
		if (blockMatch) {
			const style = blockMatch[1];
			const blockLines = [];
			while (i + 1 < lines.length) {
				const nextLine = lines[i + 1] ?? "";
				if (nextLine.trim() === "" || /^[ \t]+/.test(nextLine)) {
					blockLines.push(nextLine);
					i += 1;
				} else break;
			}
			const nonEmptyIndents = blockLines.filter((l) => l.trim().length > 0).map((l) => /^[ \t]*/.exec(l)?.[0].length ?? 0);
			const minIndent = nonEmptyIndents.length > 0 ? Math.min(...nonEmptyIndents) : 0;
			const dedented = blockLines.map((l) => l.trim() === "" ? "" : l.slice(minIndent));
			if (style === "|") description = dedented.join("\n").trim();
			else {
				const paragraphs = [];
				let current = [];
				for (const l of dedented) if (l === "") {
					if (current.length > 0) {
						paragraphs.push(current.join(" "));
						current = [];
					}
				} else current.push(l.trim());
				if (current.length > 0) paragraphs.push(current.join(" "));
				description = paragraphs.join("\n\n").trim();
			}
			continue;
		}
		const parts = rest ? [rest] : [];
		if (!(rest.startsWith("\"") && rest.endsWith("\"") && rest.length >= 2 || rest.startsWith("'") && rest.endsWith("'") && rest.length >= 2)) while (i + 1 < lines.length) {
			const nextLine = lines[i + 1] ?? "";
			if (/^[ \t]+\S/.test(nextLine)) {
				parts.push(nextLine.trim());
				i += 1;
			} else break;
		}
		description = stripMatchingQuotes(parts.join(" ").trim()).trim();
	}
	return {
		name: name$1,
		description
	};
}
function parseSkillMarkdown(raw, filePath) {
	const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u.exec(raw);
	if (!match?.[1]) throw new Error(`${PROVIDER_NAME}: ${filePath} thiếu frontmatter YAML`);
	const { name: name$1, description } = parseYamlFrontmatter(match[1]);
	if (!description) throw new Error(`${PROVIDER_NAME}: ${filePath} thiếu trường description`);
	return {
		name: name$1,
		description,
		content: raw.slice(match[0].length).trim()
	};
}
function defaultSkillsRoot() {
	return fileURLToPath(new URL("../skills/", import.meta.url));
}
/**
* Register the 2 bundled Marcom skills explicitly via `ctx.skills.registerProvider`
* at `BUNDLED_SKILL_RANK` (600) so project/user skills can override them cleanly.
*/
function registerListeningSkills(ctx, skillsRoot = defaultSkillsRoot()) {
	const skills = ctx.get("skills");
	if (!skills) return;
	skills.registerProvider((control) => ({
		name: PROVIDER_NAME,
		async list(options) {
			const candidates = [];
			let complete = true;
			for (const skillName of BUNDLED_SKILL_NAMES) {
				const dir = join(skillsRoot, skillName);
				const filePath = join(dir, "SKILL.md");
				try {
					const parsed = parseSkillMarkdown(await readFile(filePath, {
						encoding: "utf8",
						signal: options.signal
					}), filePath);
					candidates.push({
						name: parsed.name || skillName,
						description: parsed.description,
						invocation: {
							modelInvocable: true,
							userInvocable: true
						},
						provider: PROVIDER_NAME,
						source: "bundled",
						rank: BUNDLED_SKILL_RANK,
						resourceBase: {
							kind: "directory",
							path: dir.split(sep).join("/")
						},
						locator: filePath
					});
				} catch (error) {
					if (options.signal?.aborted) throw error;
					const code = error instanceof Error && "code" in error ? error.code : void 0;
					if (code !== "ENOENT" && code !== "ENOTDIR") complete = false;
				}
			}
			return {
				candidates,
				complete
			};
		},
		async get(candidate, options) {
			const { rank: _rank, locator, ...summary } = candidate;
			const filePath = typeof locator === "string" ? locator : join(skillsRoot, candidate.name, "SKILL.md");
			try {
				const parsed = parseSkillMarkdown(await readFile(filePath, {
					encoding: "utf8",
					signal: options.signal
				}), filePath);
				return {
					...summary,
					content: parsed.content
				};
			} catch (error) {
				if (options.signal?.aborted) throw error;
				const code = error instanceof Error && "code" in error ? error.code : void 0;
				if (code === "ENOENT" || code === "ENOTDIR") {
					control.invalidate();
					return;
				}
				throw error;
			}
		}
	}));
}

//#endregion
//#region src/storage/sqlite-repo.ts
function mapRow(row) {
	return {
		id: row.id,
		source: row.source,
		channelType: row.channel_type,
		publisher: row.publisher,
		publisherTier: row.publisher_tier === 1 || row.publisher_tier === 2 ? row.publisher_tier : 3,
		url: row.url,
		canonicalUrl: row.canonical_url,
		title: row.title,
		content: row.content,
		mediaType: row.media_type,
		mediaText: row.media_text,
		publishedAt: row.published_at,
		publishedDate: row.published_date,
		dateUncertain: row.date_uncertain === 1,
		collectedAt: row.collected_at,
		readCount: row.read_count === null ? null : Number(row.read_count),
		engagementTotal: Number(row.engagement_total ?? 0),
		metricSource: row.metric_source,
		analysisStatus: row.analysis_status,
		isRelevant: row.is_relevant === null ? null : row.is_relevant === 1,
		isOldRecycled: row.is_old_recycled === 1,
		sentiment: row.sentiment ?? null,
		crisisLevel: Math.max(0, Math.min(3, Number(row.crisis_level ?? 0))),
		topic: row.topic ?? null,
		eventClusterId: row.event_cluster_id ?? null,
		summary: row.summary ?? null
	};
}
function buildFtsQuery(raw) {
	const tokens = raw.trim().split(/\s+/).map((t) => t.replace(/["'*^()[\]{}:]/g, "").trim()).filter(Boolean);
	if (tokens.length === 0) return "";
	return tokens.map((t) => `"${t}"`).join(" AND ");
}
var SqliteMentionRepository = class {
	db;
	constructor(dbPath) {
		if (dbPath !== ":memory:") mkdirSync(dirname(dbPath), { recursive: true });
		this.db = new DatabaseSync(dbPath);
		this.initSchema();
	}
	initSchema() {
		this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;

      CREATE TABLE IF NOT EXISTS mentions (
        id TEXT PRIMARY KEY,
        source TEXT NOT NULL,
        channel_type TEXT NOT NULL,
        publisher TEXT NOT NULL,
        publisher_tier INTEGER NOT NULL DEFAULT 3,
        url TEXT NOT NULL,
        canonical_url TEXT NOT NULL,
        title TEXT NOT NULL,
        content TEXT NOT NULL DEFAULT '',
        media_type TEXT NOT NULL DEFAULT 'none',
        media_text TEXT NOT NULL DEFAULT '',
        published_at TEXT NOT NULL,
        published_date TEXT NOT NULL,
        date_uncertain INTEGER NOT NULL DEFAULT 0,
        collected_at TEXT NOT NULL,
        read_count INTEGER,
        engagement_total INTEGER NOT NULL DEFAULT 0,
        metric_source TEXT NOT NULL DEFAULT 'unavailable',
        analysis_status TEXT NOT NULL DEFAULT 'pending',
        is_relevant INTEGER,
        is_old_recycled INTEGER NOT NULL DEFAULT 0,
        sentiment TEXT,
        crisis_level INTEGER NOT NULL DEFAULT 0,
        topic TEXT,
        event_cluster_id TEXT,
        summary TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_mentions_published_date ON mentions(published_date);
      CREATE INDEX IF NOT EXISTS idx_mentions_canonical_url ON mentions(canonical_url);
      CREATE INDEX IF NOT EXISTS idx_mentions_is_relevant ON mentions(is_relevant);
      CREATE INDEX IF NOT EXISTS idx_mentions_crisis_level ON mentions(crisis_level);
      CREATE INDEX IF NOT EXISTS idx_mentions_published_at ON mentions(published_at);

      CREATE VIRTUAL TABLE IF NOT EXISTS mentions_fts USING fts5(
        mention_id UNINDEXED,
        title,
        content,
        media_text,
        publisher,
        topic,
        summary,
        tokenize = 'unicode61'
      );
    `);
	}
	syncFts(id) {
		this.db.prepare("DELETE FROM mentions_fts WHERE mention_id = ?").run(id);
		this.db.prepare(`
      INSERT INTO mentions_fts (mention_id, title, content, media_text, publisher, topic, summary)
      SELECT id, title, content, media_text, publisher, COALESCE(topic, ''), COALESCE(summary, '')
      FROM mentions
      WHERE id = ?
    `).run(id);
	}
	upsertMany(mentions) {
		let inserted = 0;
		let updated = 0;
		let deduplicated = 0;
		const pendingIds = [];
		const pendingSet = /* @__PURE__ */ new Set();
		const findById = this.db.prepare("SELECT id, engagement_total, read_count, analysis_status, media_text FROM mentions WHERE id = ?");
		const findByCanonical = this.db.prepare("SELECT id, engagement_total, read_count, analysis_status, media_text FROM mentions WHERE canonical_url = ? LIMIT 1");
		const insertStmt = this.db.prepare(`
      INSERT INTO mentions (
        id, source, channel_type, publisher, publisher_tier,
        url, canonical_url, title, content, media_type, media_text,
        published_at, published_date, date_uncertain, collected_at,
        read_count, engagement_total, metric_source,
        analysis_status, is_relevant, is_old_recycled, sentiment,
        crisis_level, topic, event_cluster_id, summary
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?
      )
    `);
		const updateMetricsStmt = this.db.prepare(`
      UPDATE mentions
      SET
        engagement_total = MAX(engagement_total, ?),
        read_count = CASE
          WHEN ? IS NULL THEN read_count
          WHEN read_count IS NULL THEN ?
          ELSE MAX(read_count, ?)
        END,
        metric_source = CASE WHEN ? != 'unavailable' THEN ? ELSE metric_source END,
        media_text = CASE WHEN ? = 1 THEN ? ELSE media_text END,
        collected_at = ?
      WHERE id = ?
    `);
		this.db.exec("BEGIN");
		try {
			for (const m of mentions) {
				const existing = findById.get(m.id) ?? findByCanonical.get(m.canonicalUrl);
				if (existing) {
					const readCountIncreased = m.readCount !== null && (existing.read_count === null || m.readCount > existing.read_count);
					const mediaTextUpdated = m.mediaText.length > existing.media_text.length;
					const changed = m.engagementTotal > existing.engagement_total || readCountIncreased || mediaTextUpdated;
					updateMetricsStmt.run(m.engagementTotal, m.readCount, m.readCount, m.readCount, m.metricSource, m.metricSource, mediaTextUpdated ? 1 : 0, m.mediaText, m.collectedAt, existing.id);
					if (mediaTextUpdated) this.syncFts(existing.id);
					if (changed) updated += 1;
					else deduplicated += 1;
					if (existing.analysis_status === "pending" && !pendingSet.has(existing.id)) {
						pendingSet.add(existing.id);
						pendingIds.push(existing.id);
					}
					continue;
				}
				insertStmt.run(m.id, m.source, m.channelType, m.publisher, m.publisherTier, m.url, m.canonicalUrl, m.title, m.content, m.mediaType, m.mediaText, m.publishedAt, m.publishedDate, m.dateUncertain ? 1 : 0, m.collectedAt, m.readCount, m.engagementTotal, m.metricSource, m.analysisStatus, m.isRelevant === null ? null : m.isRelevant ? 1 : 0, m.isOldRecycled ? 1 : 0, m.sentiment, m.crisisLevel, m.topic, m.eventClusterId, m.summary);
				this.syncFts(m.id);
				inserted += 1;
				if (m.analysisStatus === "pending" && !pendingSet.has(m.id)) {
					pendingSet.add(m.id);
					pendingIds.push(m.id);
				}
			}
			this.db.exec("COMMIT");
		} catch (error) {
			this.db.exec("ROLLBACK");
			throw error;
		}
		return {
			inserted,
			updated,
			deduplicated,
			pendingIds
		};
	}
	getByIds(ids) {
		if (ids.length === 0) return [];
		const placeholders = ids.map(() => "?").join(", ");
		return this.db.prepare(`SELECT * FROM mentions WHERE id IN (${placeholders})`).all(...ids).map(mapRow);
	}
	updateMediaText(id, mediaText, contentIfEmpty) {
		if (this.db.prepare(`
      UPDATE mentions
      SET
        media_text = ?,
        content = CASE WHEN length(trim(content)) < 40 AND ? IS NOT NULL AND length(?) > length(content) THEN ? ELSE content END
      WHERE id = ?
    `).run(mediaText, contentIfEmpty ?? null, contentIfEmpty ?? "", contentIfEmpty ?? "", id).changes > 0) {
			this.syncFts(id);
			return true;
		}
		return false;
	}
	saveAnalysis(items) {
		let updated = 0;
		const highCrisisIds = [];
		const stmt = this.db.prepare(`
      UPDATE mentions
      SET
        analysis_status = 'analyzed',
        is_relevant = ?,
        is_old_recycled = ?,
        sentiment = ?,
        crisis_level = ?,
        topic = ?,
        event_cluster_id = COALESCE(?, event_cluster_id),
        summary = ?
      WHERE id = ?
    `);
		this.db.exec("BEGIN");
		try {
			for (const item of items) if (stmt.run(item.isRelevant ? 1 : 0, item.isOldRecycled ? 1 : 0, item.sentiment, item.crisisLevel, item.topic, item.eventClusterId ?? null, item.summary, item.id).changes > 0) {
				this.syncFts(item.id);
				updated += 1;
				if (item.isRelevant && !item.isOldRecycled && item.crisisLevel >= 2) highCrisisIds.push(item.id);
			}
			this.db.exec("COMMIT");
		} catch (error) {
			this.db.exec("ROLLBACK");
			throw error;
		}
		return {
			updated,
			highCrisisIds
		};
	}
	query(filter) {
		const conditions = [];
		const params = [];
		if (filter.dateFrom) {
			conditions.push("m.published_date >= ?");
			params.push(filter.dateFrom);
		}
		if (filter.dateTo) {
			conditions.push("m.published_date <= ?");
			params.push(filter.dateTo);
		}
		if (filter.channelType) {
			conditions.push("m.channel_type = ?");
			params.push(filter.channelType);
		}
		if (filter.sentiment) {
			conditions.push("m.sentiment = ?");
			params.push(filter.sentiment);
		}
		if (filter.minCrisisLevel !== void 0) {
			conditions.push("m.crisis_level >= ?");
			params.push(filter.minCrisisLevel);
		}
		if (filter.onlyRelevant === true) conditions.push("m.is_relevant = 1");
		if (filter.excludeOldRecycled === true) conditions.push("m.is_old_recycled = 0");
		if (filter.analysisStatus) {
			conditions.push("m.analysis_status = ?");
			params.push(filter.analysisStatus);
		}
		if (filter.topic) {
			conditions.push("LOWER(COALESCE(m.topic, '')) LIKE ?");
			params.push(`%${filter.topic.toLowerCase()}%`);
		}
		let joinClause = "";
		if (filter.search && filter.search.trim().length > 0) {
			const ftsQuery = buildFtsQuery(filter.search);
			if (!ftsQuery) return {
				items: [],
				stats: {
					totalMatched: 0,
					positive: 0,
					neutral: 0,
					negative: 0,
					pending: 0,
					maxCrisisLevel: 0
				}
			};
			joinClause = "JOIN mentions_fts fts ON fts.mention_id = m.id";
			conditions.push("mentions_fts MATCH ?");
			params.push(ftsQuery);
		}
		const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
		const limit = Math.max(1, Math.min(200, filter.limit ?? 50));
		const statsRow = this.db.prepare(`
      SELECT
        COUNT(*) AS total_matched,
        SUM(CASE WHEN m.sentiment = 'positive' THEN 1 ELSE 0 END) AS positive,
        SUM(CASE WHEN m.sentiment = 'neutral' THEN 1 ELSE 0 END) AS neutral,
        SUM(CASE WHEN m.sentiment = 'negative' THEN 1 ELSE 0 END) AS negative,
        SUM(CASE WHEN m.analysis_status = 'pending' THEN 1 ELSE 0 END) AS pending,
        COALESCE(MAX(m.crisis_level), 0) AS max_crisis_level
      FROM mentions m
      ${joinClause}
      ${whereClause}
    `).get(...params);
		return {
			items: this.db.prepare(`
      SELECT m.*
      FROM mentions m
      ${joinClause}
      ${whereClause}
      ORDER BY m.crisis_level DESC, m.published_at DESC
      LIMIT ?
    `).all(...params, limit).map(mapRow),
			stats: {
				totalMatched: Number(statsRow?.total_matched ?? 0),
				positive: Number(statsRow?.positive ?? 0),
				neutral: Number(statsRow?.neutral ?? 0),
				negative: Number(statsRow?.negative ?? 0),
				pending: Number(statsRow?.pending ?? 0),
				maxCrisisLevel: Math.max(0, Math.min(3, Number(statsRow?.max_crisis_level ?? 0)))
			}
		};
	}
	dailyPressReport(options) {
		const includeUnanalyzed = options.includeUnanalyzed === true;
		const excludeDateUncertain = options.excludeDateUncertain !== false;
		const conditions = [
			"published_date >= ?",
			"published_date <= ?",
			"is_old_recycled = 0"
		];
		const params = [options.dateFrom, options.dateTo];
		if (includeUnanalyzed) conditions.push("(is_relevant = 1 OR analysis_status = 'pending')");
		else conditions.push("is_relevant = 1");
		if (options.channelType === "press" || options.channelType === "social") {
			conditions.push("channel_type = ?");
			params.push(options.channelType);
		}
		const whereClause = `WHERE ${conditions.join(" AND ")}`;
		const candidateRows = this.db.prepare(`
      SELECT *
      FROM mentions
      ${whereClause}
      ORDER BY crisis_level DESC, publisher_tier ASC, engagement_total DESC, published_at DESC
    `).all(...params);
		const normalizedKeywords = (options.keywords ?? []).map((kw) => kw.trim().normalize("NFC").toLowerCase()).filter(Boolean);
		const includedMentions = [];
		let dateUncertainExcluded = 0;
		for (const raw of candidateRows) {
			if (normalizedKeywords.length > 0) {
				const haystack = `${raw.title}\n${raw.content}\n${raw.topic ?? ""}`.normalize("NFC").toLowerCase();
				if (!normalizedKeywords.some((kw) => haystack.includes(kw))) continue;
			}
			if (excludeDateUncertain && raw.date_uncertain === 1) {
				dateUncertainExcluded += 1;
				continue;
			}
			includedMentions.push(mapRow(raw));
		}
		const allMetricSources = /* @__PURE__ */ new Set();
		let totalReadCount = null;
		let totalEngagement = 0;
		let totalArticles = 0;
		let pressArticles = 0;
		let socialMentions = 0;
		let positive = 0;
		let neutral = 0;
		let negative = 0;
		let tier1Count = 0;
		let tier2Count = 0;
		let tier3Count = 0;
		const byDateMap = /* @__PURE__ */ new Map();
		const clusterMap = /* @__PURE__ */ new Map();
		for (const m of includedMentions) {
			let bucket = byDateMap.get(m.publishedDate);
			if (!bucket) {
				bucket = {
					publishedDate: m.publishedDate,
					totalArticles: 0,
					pressArticles: 0,
					socialMentions: 0,
					positive: 0,
					neutral: 0,
					negative: 0,
					unanalyzed: 0,
					readCountTotal: null,
					engagementTotal: 0,
					tier1Count: 0,
					tier2Count: 0,
					tier3Count: 0,
					metricSources: /* @__PURE__ */ new Set()
				};
				byDateMap.set(m.publishedDate, bucket);
			}
			bucket.totalArticles += 1;
			totalArticles += 1;
			if (m.channelType === "press") {
				bucket.pressArticles += 1;
				pressArticles += 1;
			} else if (m.channelType === "social") {
				bucket.socialMentions += 1;
				socialMentions += 1;
			}
			if (m.sentiment === "positive") {
				bucket.positive += 1;
				positive += 1;
			} else if (m.sentiment === "neutral") {
				bucket.neutral += 1;
				neutral += 1;
			} else if (m.sentiment === "negative") {
				bucket.negative += 1;
				negative += 1;
			}
			if (m.analysisStatus === "pending") bucket.unanalyzed += 1;
			if (m.readCount !== null) {
				bucket.readCountTotal = (bucket.readCountTotal ?? 0) + m.readCount;
				totalReadCount = (totalReadCount ?? 0) + m.readCount;
			}
			bucket.engagementTotal += m.engagementTotal;
			totalEngagement += m.engagementTotal;
			if (m.publisherTier === 1) {
				bucket.tier1Count += 1;
				tier1Count += 1;
			} else if (m.publisherTier === 2) {
				bucket.tier2Count += 1;
				tier2Count += 1;
			} else {
				bucket.tier3Count += 1;
				tier3Count += 1;
			}
			if (m.metricSource) {
				bucket.metricSources.add(m.metricSource);
				allMetricSources.add(m.metricSource);
			}
			const clusterKey = m.eventClusterId ?? m.id;
			const existing = clusterMap.get(clusterKey);
			if (!existing) clusterMap.set(clusterKey, {
				count: 1,
				rep: m,
				engagement: m.engagementTotal,
				readCount: m.readCount,
				maxCrisis: m.crisisLevel
			});
			else {
				existing.count += 1;
				existing.engagement += m.engagementTotal;
				if (m.readCount !== null) existing.readCount = (existing.readCount ?? 0) + m.readCount;
				if (m.crisisLevel > existing.maxCrisis) existing.maxCrisis = m.crisisLevel;
				if (m.publisherTier < existing.rep.publisherTier) existing.rep = m;
			}
		}
		const byDate = [...byDateMap.values()].sort((a, b) => b.publishedDate.localeCompare(a.publishedDate)).map((bucket) => ({
			publishedDate: bucket.publishedDate,
			totalArticles: bucket.totalArticles,
			pressArticles: bucket.pressArticles,
			socialMentions: bucket.socialMentions,
			positive: bucket.positive,
			neutral: bucket.neutral,
			negative: bucket.negative,
			unanalyzed: bucket.unanalyzed,
			readCountTotal: bucket.readCountTotal,
			engagementTotal: bucket.engagementTotal,
			tier1Count: bucket.tier1Count,
			tier2Count: bucket.tier2Count,
			tier3Count: bucket.tier3Count,
			metricSources: [...bucket.metricSources]
		}));
		const topClusters = [...clusterMap.entries()].sort((a, b) => {
			if (b[1].maxCrisis !== a[1].maxCrisis) return b[1].maxCrisis - a[1].maxCrisis;
			if (b[1].count !== a[1].count) return b[1].count - a[1].count;
			return b[1].engagement - a[1].engagement;
		}).slice(0, 10).map(([clusterId, entry]) => ({
			clusterId,
			articleCount: entry.count,
			publishedDate: entry.rep.publishedDate,
			title: entry.rep.title,
			publisher: entry.rep.publisher,
			publisherTier: entry.rep.publisherTier,
			url: entry.rep.url,
			sentiment: entry.rep.sentiment,
			crisisLevel: entry.maxCrisis,
			topic: entry.rep.topic,
			summary: entry.rep.summary,
			engagementTotal: entry.engagement,
			readCount: entry.readCount
		}));
		return {
			dateFrom: options.dateFrom,
			dateTo: options.dateTo,
			includeUnanalyzed,
			totals: {
				totalArticles,
				pressArticles,
				socialMentions,
				positive,
				neutral,
				negative,
				readCountTotal: totalReadCount,
				engagementTotal: totalEngagement,
				tier1Count,
				tier2Count,
				tier3Count,
				metricSources: [...allMetricSources],
				dateUncertainExcluded
			},
			byDate,
			topClusters
		};
	}
	countByPublishedWindow(fromIso, toIso) {
		const row = this.db.prepare("SELECT COUNT(*) AS cnt FROM mentions WHERE published_at >= ? AND published_at <= ?").get(fromIso, toIso);
		return Number(row?.cnt ?? 0);
	}
	findRecentForClustering(windowStartIso, limit = 200) {
		return this.db.prepare(`
      SELECT id, title, published_at, event_cluster_id
      FROM mentions
      WHERE published_at >= ?
      ORDER BY published_at DESC
      LIMIT ?
    `).all(windowStartIso, limit).map((r) => ({
			id: r.id,
			title: r.title,
			publishedAt: r.published_at,
			eventClusterId: r.event_cluster_id ?? null
		}));
	}
	close() {
		this.db.close();
	}
};

//#endregion
//#region src/storage/watchlist-domain.ts
const mentionSourceSchema = z.enum([
	"rss_news",
	"apify",
	"smcc",
	"socialheat"
]);
const watchlistSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	keywords: z.array(z.string().min(1)).min(1),
	excludeKeywords: z.array(z.string()),
	sources: z.array(mentionSourceSchema),
	enabled: z.boolean(),
	crisisNegativeRatio: z.number().min(0).max(1),
	crisisSpikeMultiplier: z.number().min(1)
});
const alertHistorySchema = z.object({
	alertId: z.string().min(1),
	clusterId: z.string().min(1),
	level: z.union([
		z.literal(0),
		z.literal(1),
		z.literal(2),
		z.literal(3)
	]),
	title: z.string().min(1),
	summary: z.string(),
	sentAt: z.string().min(1),
	channel: z.enum([
		"in_app",
		"webhook",
		"in_app+webhook"
	]),
	dedupKey: z.string().min(1),
	mentionIds: z.array(z.string())
});
const DEFAULT_WATCHLISTS = [{
	id: "phu-quoc",
	name: "Phú Quốc — Du lịch, Hạ tầng & Dư luận",
	keywords: [
		"Phú Quốc",
		"Sun Group Phú Quốc",
		"du lịch Phú Quốc",
		"hạ tầng Phú Quốc"
	],
	excludeKeywords: [
		"tuyển dụng",
		"bán vé máy bay giá rẻ",
		"combo giá sốc",
		"rao vặt"
	],
	sources: ["rss_news", "apify"],
	enabled: true,
	crisisNegativeRatio: .35,
	crisisSpikeMultiplier: 2.5
}, {
	id: "apec-phu-quoc",
	name: "APEC 2027 Phú Quốc — Chuẩn bị & Sự kiện",
	keywords: [
		"APEC Phú Quốc",
		"APEC 2027",
		"APEC Kiên Giang",
		"hạ tầng APEC"
	],
	excludeKeywords: ["tuyển dụng", "rao vặt"],
	sources: ["rss_news", "apify"],
	enabled: true,
	crisisNegativeRatio: .25,
	crisisSpikeMultiplier: 2
}];
var MemoryWatchlistStore = class {
	watchlists = /* @__PURE__ */ new Map();
	alerts = /* @__PURE__ */ new Map();
	constructor(seedDefaults = true) {
		if (seedDefaults) for (const w of DEFAULT_WATCHLISTS) this.watchlists.set(w.id, structuredClone(w));
	}
	listWatchlists() {
		return [...this.watchlists.values()];
	}
	getWatchlist(id) {
		return this.watchlists.get(id);
	}
	async upsertWatchlist(record) {
		const parsed = watchlistSchema.parse(record);
		this.watchlists.set(parsed.id, parsed);
		return parsed;
	}
	async deleteWatchlist(id) {
		return this.watchlists.delete(id);
	}
	listAlerts() {
		return [...this.alerts.values()].sort((a, b) => b.sentAt.localeCompare(a.sentAt));
	}
	findAlertByDedupKey(dedupKey) {
		for (const alert of this.alerts.values()) if (alert.dedupKey === dedupKey) return alert;
	}
	async recordAlert(alert) {
		const parsed = alertHistorySchema.parse(alert);
		this.alerts.set(parsed.alertId, parsed);
		return parsed;
	}
	close() {}
};
async function openWatchlistStore(ctx) {
	const storageDomain = ctx.get("storageDomain");
	if (!storageDomain) return new MemoryWatchlistStore(true);
	const { defineDomain, domainTable } = await import("@deepseek-ai/dsh-storage-domain");
	const domainSpec = defineDomain({
		name: "social_listening",
		version: 1,
		tables: {
			watchlists: domainTable(watchlistSchema),
			alert_history: domainTable(alertHistorySchema)
		}
	});
	const domain = await storageDomain.open(domainSpec);
	const watchlistsTable = domain.table("watchlists");
	const alertsTable = domain.table("alert_history");
	if (watchlistsTable.size === 0) for (const w of DEFAULT_WATCHLISTS) await watchlistsTable.put(w.id, w);
	return {
		listWatchlists() {
			return [...watchlistsTable.entries()].map(([, value]) => value);
		},
		getWatchlist(id) {
			return watchlistsTable.get(id);
		},
		async upsertWatchlist(record) {
			const parsed = watchlistSchema.parse(record);
			await watchlistsTable.put(parsed.id, parsed);
			return parsed;
		},
		async deleteWatchlist(id) {
			return await watchlistsTable.delete(id);
		},
		listAlerts() {
			return [...alertsTable.entries()].map(([, value]) => value).sort((a, b) => b.sentAt.localeCompare(a.sentAt));
		},
		findAlertByDedupKey(dedupKey) {
			for (const [, value] of alertsTable.entries()) {
				const alert = value;
				if (alert.dedupKey === dedupKey) return alert;
			}
		},
		async recordAlert(alert) {
			const parsed = alertHistorySchema.parse(alert);
			await alertsTable.put(parsed.alertId, parsed);
			return parsed;
		},
		close() {
			return domain.close();
		}
	};
}

//#endregion
//#region src/tools/daily-press-report.ts
const ISO_DATE_RE$1 = /^\d{4}-\d{2}-\d{2}$/;
function assertValidIsoDate$1(value, fieldName) {
	const trimmed = value.trim();
	if (!ISO_DATE_RE$1.test(trimmed)) throw new Error(`Tham số '${fieldName}' không hợp lệ ('${value}'): yêu cầu định dạng YYYY-MM-DD.`);
	const [yearStr, monthStr, dayStr] = trimmed.split("-");
	const year = Number(yearStr);
	const month = Number(monthStr);
	const day = Number(dayStr);
	const probe = new Date(Date.UTC(year, month - 1, day));
	if (probe.getUTCFullYear() !== year || probe.getUTCMonth() + 1 !== month || probe.getUTCDate() !== day) throw new Error(`Tham số '${fieldName}' không phải ngày dương lịch hợp lệ ('${value}').`);
	return trimmed;
}
function escapeMarkdownCell(value) {
	return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}
function formatClusterHeadline(title, publisher, tier) {
	const cleanTitle = title.trim();
	const cleanPublisher = publisher.trim();
	if (!cleanPublisher) return `${cleanTitle} (Tier ${tier})`;
	const escapedPub = cleanPublisher.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
	if (new RegExp(`(?:[-–—|]\\s*)?${escapedPub}$`, "i").test(cleanTitle)) return `${cleanTitle} (Tier ${tier})`;
	return `${cleanTitle} — ${cleanPublisher} (Tier ${tier})`;
}
function formatMetricSummary(readCountTotal, engagementTotal, tier1, tier2, tier3, metricSources) {
	const sourceLabel = metricSources.length > 0 ? metricSources.join(", ") : "unavailable";
	const tierPart = `Tier 1: ${tier1}, Tier 2: ${tier2}, Tier 3: ${tier3}`;
	if (readCountTotal !== null) return `Lượt đọc: ${readCountTotal.toLocaleString("vi-VN")} | Tương tác MXH: ${engagementTotal.toLocaleString("vi-VN")} | ${tierPart} [nguồn: ${sourceLabel}]`;
	return `Tương tác MXH: ${engagementTotal.toLocaleString("vi-VN")} | ${tierPart} (báo chí không công khai lượt đọc — nguồn: ${sourceLabel})`;
}
function createDailyPressReportTool(runtime) {
	return defineTool({
		name: "listening_daily_press_report",
		description: "Chạy SQL tổng hợp Báo cáo báo chí lãnh đạo gom theo ngày đăng gốc (published_date) trên tập bài đúng chủ đề và không phải tin cũ đào lại (is_relevant = 1 AND is_old_recycled = 0). Hiển thị minh bạch nguồn chỉ số lượt đọc/tương tác và phân bổ hạng đầu báo Tier 1/2/3.",
		environment: "independent",
		isConcurrencySafe: () => true,
		parameters: {
			dateFrom: {
				type: "string",
				description: "Ngày bắt đầu (YYYY-MM-DD, múi giờ +07:00). Mặc định 7 ngày trước."
			},
			dateTo: {
				type: "string",
				description: "Ngày kết thúc (YYYY-MM-DD, múi giờ +07:00). Mặc định hôm nay."
			},
			watchlistId: {
				type: "string",
				description: "Lọc theo bộ từ khóa của 1 watchlist cụ thể (vd: \"phu-quoc\", \"apec-phu-quoc\")."
			},
			includeUnanalyzed: {
				type: "boolean",
				description: "Nếu true, bao gồm cả bài đang chờ AI phân tích (analysis_status = pending) để xem nhanh trước khi lọc ngữ nghĩa."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					dateFrom: {
						type: "string",
						required: true
					},
					dateTo: {
						type: "string",
						required: true
					},
					includeUnanalyzed: {
						type: "boolean",
						required: true
					},
					totals: {
						type: "object",
						additionalProperties: false,
						required: true,
						properties: {
							totalArticles: {
								type: "integer",
								required: true
							},
							pressArticles: {
								type: "integer",
								required: true
							},
							socialMentions: {
								type: "integer",
								required: true
							},
							positive: {
								type: "integer",
								required: true
							},
							neutral: {
								type: "integer",
								required: true
							},
							negative: {
								type: "integer",
								required: true
							},
							readCountTotal: {
								oneOf: [{ type: "integer" }, { type: "null" }],
								required: true
							},
							engagementTotal: {
								type: "integer",
								required: true
							},
							tier1Count: {
								type: "integer",
								required: true
							},
							tier2Count: {
								type: "integer",
								required: true
							},
							tier3Count: {
								type: "integer",
								required: true
							},
							metricSources: {
								type: "array",
								items: { type: "string" },
								required: true
							},
							dateUncertainExcluded: { type: "integer" }
						}
					},
					byDate: {
						type: "array",
						required: true,
						items: {
							type: "object",
							additionalProperties: false,
							properties: {
								publishedDate: {
									type: "string",
									required: true
								},
								totalArticles: {
									type: "integer",
									required: true
								},
								pressArticles: {
									type: "integer",
									required: true
								},
								socialMentions: {
									type: "integer",
									required: true
								},
								positive: {
									type: "integer",
									required: true
								},
								neutral: {
									type: "integer",
									required: true
								},
								negative: {
									type: "integer",
									required: true
								},
								unanalyzed: {
									type: "integer",
									required: true
								},
								readCountTotal: {
									oneOf: [{ type: "integer" }, { type: "null" }],
									required: true
								},
								engagementTotal: {
									type: "integer",
									required: true
								},
								tier1Count: {
									type: "integer",
									required: true
								},
								tier2Count: {
									type: "integer",
									required: true
								},
								tier3Count: {
									type: "integer",
									required: true
								},
								metricSources: {
									type: "array",
									items: { type: "string" },
									required: true
								}
							}
						}
					},
					topClusters: {
						type: "array",
						required: true,
						items: {
							type: "object",
							additionalProperties: false,
							properties: {
								clusterId: {
									type: "string",
									required: true
								},
								articleCount: {
									type: "integer",
									required: true
								},
								publishedDate: {
									type: "string",
									required: true
								},
								title: {
									type: "string",
									required: true
								},
								publisher: {
									type: "string",
									required: true
								},
								publisherTier: {
									type: "integer",
									required: true
								},
								url: {
									type: "string",
									required: true
								},
								sentiment: {
									type: "string",
									required: true
								},
								crisisLevel: {
									type: "integer",
									required: true
								},
								topic: {
									type: "string",
									required: true
								},
								summary: {
									type: "string",
									required: true
								},
								engagementTotal: {
									type: "integer",
									required: true
								},
								readCount: {
									oneOf: [{ type: "integer" }, { type: "null" }],
									required: true
								}
							}
						}
					}
				}
			},
			render(_args, value) {
				const t = value.totals;
				const lines = [
					`BÁO CÁO BÁO CHÍ & MXH THEO NGÀY ĐĂNG GỐC (${value.dateFrom} → ${value.dateTo})`,
					`Tổng cộng: ${t.totalArticles} bài (Báo chí: ${t.pressArticles}, MXH: ${t.socialMentions}) | Sắc thái: +${t.positive} tích cực / ${t.neutral} trung lập / -${t.negative} tiêu cực`,
					`Chỉ số tiếp cận: ${formatMetricSummary(t.readCountTotal, t.engagementTotal, t.tier1Count, t.tier2Count, t.tier3Count, t.metricSources)}`,
					"",
					"| Ngày đăng | Tổng bài | Tích cực / Trung lập / Tiêu cực | Lượt đọc / Tương tác & Hạng báo |",
					"| :--- | :---: | :---: | :--- |"
				];
				for (const row of value.byDate) {
					const metricCell = escapeMarkdownCell(formatMetricSummary(row.readCountTotal, row.engagementTotal, row.tier1Count, row.tier2Count, row.tier3Count, row.metricSources));
					lines.push(`| ${escapeMarkdownCell(row.publishedDate)} | ${row.totalArticles} | +${row.positive} / ${row.neutral} / -${row.negative} | ${metricCell} |`);
				}
				if (value.topClusters.length > 0) {
					lines.push("", "Top cụm sự kiện nổi bật:");
					for (const cluster of value.topClusters) {
						const headline = formatClusterHeadline(cluster.title, cluster.publisher, cluster.publisherTier);
						lines.push(`- [${cluster.publishedDate}] (${cluster.articleCount} bài | Cấp ${cluster.crisisLevel} | ${cluster.sentiment}) ${headline}\n  Link: ${cluster.url}`);
					}
				}
				return [{
					type: "text",
					text: lines.join("\n")
				}];
			},
			presentationMeta(_args, value) {
				return {
					kind: "daily_press_report",
					dateFrom: value.dateFrom,
					dateTo: value.dateTo,
					includeUnanalyzed: value.includeUnanalyzed,
					totals: value.totals,
					byDate: value.byDate,
					topClusters: value.topClusters.slice(0, 8)
				};
			}
		},
		async execute(args, exec) {
			exec.signal.throwIfAborted();
			const now = /* @__PURE__ */ new Date();
			const dateTo = args.dateTo !== void 0 ? assertValidIsoDate$1(args.dateTo, "dateTo") : toVietnamIso(now).date;
			const dateFrom = args.dateFrom !== void 0 ? assertValidIsoDate$1(args.dateFrom, "dateFrom") : toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 144 * 3600 * 1e3)).date;
			let keywords;
			if (args.watchlistId !== void 0) {
				const watchlistId = args.watchlistId.trim();
				const wl = runtime.watchlists.getWatchlist(watchlistId);
				if (!wl) throw new Error(`Không tìm thấy watchlist '${watchlistId}'.`);
				keywords = wl.keywords;
			}
			const report = runtime.repo.dailyPressReport({
				dateFrom,
				dateTo,
				keywords,
				includeUnanalyzed: args.includeUnanalyzed
			});
			return {
				dateFrom: report.dateFrom,
				dateTo: report.dateTo,
				includeUnanalyzed: report.includeUnanalyzed,
				totals: report.totals,
				byDate: report.byDate,
				topClusters: report.topClusters.map((c) => ({
					clusterId: c.clusterId,
					articleCount: c.articleCount,
					publishedDate: c.publishedDate,
					title: c.title,
					publisher: c.publisher,
					publisherTier: c.publisherTier,
					url: c.url,
					sentiment: c.sentiment ?? "pending",
					crisisLevel: c.crisisLevel,
					topic: c.topic ?? "",
					summary: c.summary ?? "",
					engagementTotal: c.engagementTotal,
					readCount: c.readCount
				}))
			};
		}
	});
}

//#endregion
//#region src/tools/enrich-article.ts
function createEnrichArticleTool(runtime) {
	return defineTool({
		name: "listening_enrich_article",
		description: "Tải toàn văn bài báo sạch (ưu tiên ctx.web.fetch, dự phòng HTTP fetch) hoặc lưu văn bản trích từ ảnh/video (media_text) cho các bài cần đọc sâu.",
		environment: "independent",
		timeoutMs: 45e3,
		parameters: {
			mentionIds: {
				type: "array",
				items: { type: "string" },
				required: true,
				description: "Danh sách ID bài viết trong SQLite cần làm giàu nội dung (tối đa 10 bài/lượt)."
			},
			fetchFullText: {
				type: "boolean",
				description: "Tải toàn văn từ URL bài viết (mặc định true)."
			},
			mediaTextOverride: {
				type: "string",
				description: "Văn bản OCR/transcript thủ công nếu muốn lưu trực tiếp vào media_text (khi chỉ truyền 1 mentionId)."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					enriched: {
						type: "array",
						required: true,
						items: {
							type: "object",
							additionalProperties: false,
							properties: {
								id: {
									type: "string",
									required: true
								},
								title: {
									type: "string",
									required: true
								},
								url: {
									type: "string",
									required: true
								},
								via: {
									type: "string",
									required: true
								},
								textLength: {
									type: "integer",
									required: true
								},
								excerpt: {
									type: "string",
									required: true
								}
							}
						}
					},
					errors: {
						type: "array",
						items: { type: "string" },
						required: true
					}
				}
			},
			render(_args, value) {
				const lines = [`Đã làm giàu nội dung cho ${value.enriched.length} bài.`];
				for (const item of value.enriched) lines.push(`- [${item.id}] (${item.via}, ${item.textLength} ký tự) ${item.title}\n  ${item.excerpt}`);
				if (value.errors.length > 0) lines.push(`Lỗi: ${value.errors.join(" | ")}`);
				return [{
					type: "text",
					text: lines.join("\n")
				}];
			},
			presentationMeta(_args, value) {
				return {
					kind: "enrich_article",
					enrichedCount: value.enriched.length,
					errorCount: value.errors.length
				};
			}
		},
		async execute(args, exec) {
			exec.signal.throwIfAborted();
			const ids = args.mentionIds.slice(0, 10);
			const records = runtime.repo.getByIds(ids);
			const byId = new Map(records.map((r) => [r.id, r]));
			const fetchFullText = args.fetchFullText !== false;
			const enriched = [];
			const errors = [];
			if (args.mediaTextOverride !== void 0 && ids.length > 1) errors.push("Cảnh báo: mediaTextOverride chỉ áp dụng khi truyền đúng 1 mentionId; đã bỏ qua mediaTextOverride và chuyển sang xử lý chuẩn.");
			for (const id of ids) {
				exec.signal.throwIfAborted();
				const record = byId.get(id);
				if (!record) {
					errors.push(`Không tìm thấy bài viết ID ${id}.`);
					continue;
				}
				if (args.mediaTextOverride && ids.length === 1) {
					const text = args.mediaTextOverride.trim();
					exec.signal.throwIfAborted();
					runtime.repo.updateMediaText(id, text);
					enriched.push({
						id,
						title: record.title,
						url: record.url,
						via: "manual_media_text",
						textLength: text.length,
						excerpt: text.slice(0, 400)
					});
					continue;
				}
				if (!fetchFullText) {
					enriched.push({
						id,
						title: record.title,
						url: record.url,
						via: "cached",
						textLength: (record.mediaText || record.content).length,
						excerpt: (record.mediaText || record.content).slice(0, 400)
					});
					continue;
				}
				try {
					const result = await enrichArticleContent(runtime.ctx, record.url, exec.signal, runtime.fetchImpl);
					exec.signal.throwIfAborted();
					const cleanedText = result.text.trim();
					if (cleanedText.length < 40 || /^google\s+news$/i.test(cleanedText)) {
						errors.push(`${id}: Nội dung trích xuất quá ngắn hoặc không hợp lệ (${cleanedText.length} ký tự); giữ nguyên dữ liệu gốc.`);
						continue;
					}
					runtime.repo.updateMediaText(id, cleanedText, cleanedText);
					enriched.push({
						id,
						title: record.title,
						url: record.url,
						via: result.via,
						textLength: cleanedText.length,
						excerpt: cleanedText.slice(0, 600)
					});
				} catch (error) {
					if (exec.signal.aborted) throw error;
					errors.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
				}
			}
			return {
				enriched,
				errors
			};
		}
	});
}

//#endregion
//#region src/tools/fetch-mentions.ts
const ALL_SOURCES = [
	"rss_news",
	"apify",
	"smcc",
	"socialheat"
];
function isMentionSource(value) {
	return ALL_SOURCES.includes(value);
}
function createFetchMentionsTool(runtime) {
	return defineTool({
		name: "listening_fetch_mentions",
		description: "Thu thập tin bài mới từ báo chí VN (RSS/Google News) và các nguồn MXH đã bật (Apify/SMCC/SocialHeat), chuẩn hóa ngày đăng gốc (+07:00), khử trùng URL, gom cụm sự kiện 48h và lưu vào SQLite.",
		environment: "independent",
		timeoutMs: 6e4,
		parameters: {
			watchlistId: {
				type: "string",
				description: "Mã watchlist cần kéo tin (vd: \"phu-quoc\", \"apec-phu-quoc\"). Nếu bỏ trống và không truyền keywords, kéo toàn bộ watchlist đang bật."
			},
			keywords: {
				type: "array",
				items: { type: "string" },
				description: "Danh sách từ khóa tìm kiếm tùy chọn (ghi đè watchlist nếu truyền)."
			},
			sources: {
				type: "array",
				items: {
					type: "string",
					enum: [
						"rss_news",
						"apify",
						"smcc",
						"socialheat"
					]
				},
				description: "Danh sách nguồn dữ liệu cần gọi. Mặc định theo cấu hình watchlist hoặc plugin."
			},
			sinceHours: {
				type: "integer",
				description: "Chỉ lấy bài đăng trong N giờ gần nhất (mặc định 48, tối đa 720)."
			},
			limit: {
				type: "integer",
				description: "Số lượng bài tối đa mỗi nguồn (mặc định 50, tối đa 200)."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					inserted: {
						type: "integer",
						required: true
					},
					updated: {
						type: "integer",
						required: true
					},
					deduplicated: {
						type: "integer",
						required: true
					},
					sourcesRun: {
						type: "array",
						items: { type: "string" },
						required: true
					},
					warnings: {
						type: "array",
						items: { type: "string" },
						required: true
					},
					pendingMentions: {
						type: "array",
						required: true,
						items: {
							type: "object",
							additionalProperties: false,
							properties: {
								id: {
									type: "string",
									required: true
								},
								title: {
									type: "string",
									required: true
								},
								publisher: {
									type: "string",
									required: true
								},
								publisherTier: {
									type: "integer",
									required: true
								},
								channelType: {
									type: "string",
									required: true
								},
								publishedDate: {
									type: "string",
									required: true
								},
								dateUncertain: {
									type: "boolean",
									required: true
								},
								url: {
									type: "string",
									required: true
								},
								excerpt: {
									type: "string",
									required: true
								},
								eventClusterId: {
									type: "string",
									required: true
								}
							}
						}
					}
				}
			},
			render(_args, value) {
				const lines = [`Đã thu thập xong từ [${value.sourcesRun.join(", ")}]: ${value.inserted} bài mới, ${value.updated} bài cập nhật chỉ số, ${value.deduplicated} bài trùng đã bỏ qua.`];
				if (value.warnings.length > 0) lines.push(`Lưu ý nguồn: ${value.warnings.join(" | ")}`);
				if (value.pendingMentions.length > 0) {
					lines.push(`\nCó ${value.pendingMentions.length} bài chờ lọc ngữ nghĩa (analysis_status = pending):`);
					for (const item of value.pendingMentions.slice(0, 20)) {
						const uncertain = item.dateUncertain ? " [ngày đăng chưa chắc chắn]" : "";
						lines.push(`- [${item.id}] (${item.publishedDate}${uncertain} | ${item.publisher} T${item.publisherTier}) ${item.title}\n  Link: ${item.url}\n  Trích: ${item.excerpt}`);
					}
				} else lines.push("Không có bài mới nào đang chờ phân tích.");
				return [{
					type: "text",
					text: lines.join("\n")
				}];
			},
			presentationMeta(_args, value) {
				return {
					kind: "fetch_mentions",
					inserted: value.inserted,
					updated: value.updated,
					deduplicated: value.deduplicated,
					pendingCount: value.pendingMentions.length,
					sourcesRun: value.sourcesRun,
					warnings: value.warnings
				};
			}
		},
		async execute(args, exec) {
			exec.signal.throwIfAborted();
			const sinceHours = Math.max(1, Math.min(720, args.sinceHours ?? 48));
			const limit = Math.max(1, Math.min(200, args.limit ?? 50));
			let keywords = args.keywords ? args.keywords.map((k) => k.trim()).filter(Boolean) : [];
			let excludeKeywords = [];
			let targetSources = [];
			if (args.watchlistId !== void 0) {
				const watchlistId = args.watchlistId.trim();
				const wl = runtime.watchlists.getWatchlist(watchlistId);
				if (!wl) throw new Error(`Không tìm thấy watchlist '${watchlistId}'.`);
				if (keywords.length === 0) keywords = [...wl.keywords];
				excludeKeywords = [...wl.excludeKeywords];
				targetSources = [...wl.sources];
			} else if (keywords.length === 0) {
				const enabled = runtime.watchlists.listWatchlists().filter((w) => w.enabled);
				const kwSet = /* @__PURE__ */ new Set();
				const exSet = /* @__PURE__ */ new Set();
				const srcSet = /* @__PURE__ */ new Set();
				for (const wl of enabled) {
					for (const k of wl.keywords) kwSet.add(k);
					for (const e of wl.excludeKeywords) exSet.add(e);
					for (const s of wl.sources) srcSet.add(s);
				}
				keywords = [...kwSet];
				excludeKeywords = [...exSet];
				targetSources = [...srcSet];
			}
			if (keywords.length === 0) return {
				inserted: 0,
				updated: 0,
				deduplicated: 0,
				sourcesRun: [],
				warnings: ["Không có từ khóa hoặc watchlist nào đang bật; bỏ qua thu thập để tránh kéo tin rác."],
				pendingMentions: []
			};
			if (args.sources && args.sources.length > 0) targetSources = args.sources.filter(isMentionSource);
			if (targetSources.length === 0) targetSources = [...runtime.config.enabledSources];
			const warnings = [];
			const sourcesRun = [];
			const rawItems = [];
			for (const source of targetSources) {
				exec.signal.throwIfAborted();
				const adapter = runtime.adapters[source];
				if (!adapter) continue;
				sourcesRun.push(source);
				try {
					const result = await adapter.fetch({
						keywords,
						excludeKeywords,
						sinceHours,
						limit,
						signal: exec.signal
					});
					if (result.warning) warnings.push(result.warning);
					rawItems.push(...result.items);
				} catch (error) {
					if (exec.signal.aborted) throw error;
					warnings.push(`Nguồn ${source} gặp lỗi: ${error instanceof Error ? error.message : String(error)}`);
				}
			}
			exec.signal.throwIfAborted();
			const now = /* @__PURE__ */ new Date();
			const normalized = rawItems.map((raw) => normalizeMention(raw, now));
			const windowStartIso = toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 48 * 3600 * 1e3)).iso;
			assignEventClusters(normalized, runtime.repo.findRecentForClustering(windowStartIso, 300));
			exec.signal.throwIfAborted();
			const summary = runtime.repo.upsertMany(normalized);
			const pendingRecords = runtime.repo.getByIds(summary.pendingIds.slice(0, 30));
			return {
				inserted: summary.inserted,
				updated: summary.updated,
				deduplicated: summary.deduplicated,
				sourcesRun,
				warnings,
				pendingMentions: pendingRecords.map((m) => ({
					id: m.id,
					title: m.title,
					publisher: m.publisher,
					publisherTier: m.publisherTier,
					channelType: m.channelType,
					publishedDate: m.publishedDate,
					dateUncertain: m.dateUncertain,
					url: m.url,
					excerpt: (m.content || m.mediaText).slice(0, 260),
					eventClusterId: m.eventClusterId ?? m.id
				}))
			};
		}
	});
}

//#endregion
//#region src/tools/manage-watchlist.ts
function normalizeStringList(items) {
	const seen = /* @__PURE__ */ new Set();
	const result = [];
	for (const raw of items) {
		const trimmed = raw.trim();
		if (!trimmed || seen.has(trimmed)) continue;
		seen.add(trimmed);
		result.push(trimmed);
	}
	return result;
}
function createManageWatchlistTool(runtime) {
	return defineTool({
		name: "listening_manage_watchlist",
		description: "Xem, thêm mới, cập nhật hoặc xóa các bộ từ khóa theo dõi (watchlist) và ngưỡng cảnh báo khủng hoảng (lưu trong storageDomain).",
		environment: "independent",
		parameters: {
			action: {
				type: "string",
				enum: [
					"list",
					"upsert",
					"delete"
				],
				required: true,
				description: "Thao tác: list (xem danh sách), upsert (thêm/sửa), delete (xóa theo id)."
			},
			watchlistId: {
				type: "string",
				description: "Mã watchlist cần xóa (khi action = delete)."
			},
			watchlist: {
				type: "object",
				additionalProperties: false,
				description: "Thông tin watchlist khi action = upsert.",
				properties: {
					id: {
						type: "string",
						required: true
					},
					name: {
						type: "string",
						required: true
					},
					keywords: {
						type: "array",
						items: { type: "string" },
						required: true
					},
					excludeKeywords: {
						type: "array",
						items: { type: "string" }
					},
					sources: {
						type: "array",
						items: {
							type: "string",
							enum: [
								"rss_news",
								"apify",
								"smcc",
								"socialheat"
							]
						}
					},
					enabled: { type: "boolean" },
					crisisNegativeRatio: { type: "number" },
					crisisSpikeMultiplier: { type: "number" }
				}
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					action: {
						type: "string",
						required: true
					},
					changedId: {
						oneOf: [{ type: "string" }, { type: "null" }],
						required: true
					},
					watchlists: {
						type: "array",
						required: true,
						items: {
							type: "object",
							additionalProperties: false,
							properties: {
								id: {
									type: "string",
									required: true
								},
								name: {
									type: "string",
									required: true
								},
								keywords: {
									type: "array",
									items: { type: "string" },
									required: true
								},
								excludeKeywords: {
									type: "array",
									items: { type: "string" },
									required: true
								},
								sources: {
									type: "array",
									items: { type: "string" },
									required: true
								},
								enabled: {
									type: "boolean",
									required: true
								},
								crisisNegativeRatio: {
									type: "number",
									required: true
								},
								crisisSpikeMultiplier: {
									type: "number",
									required: true
								}
							}
						}
					}
				}
			},
			render(_args, value) {
				const lines = [`Danh sách watchlist hiện hành (${value.watchlists.length} mục):`];
				for (const wl of value.watchlists) {
					const state = wl.enabled ? "BẬT" : "TẮT";
					lines.push(`- [${wl.id}] (${state}) ${wl.name}\n  Từ khóa: ${wl.keywords.join(", ")}\n  Loại trừ: ${wl.excludeKeywords.join(", ") || "(không)"}\n  Nguồn: ${wl.sources.join(", ")} | Ngưỡng tiêu cực: ${Math.round(wl.crisisNegativeRatio * 100)}% | Đột biến: ${wl.crisisSpikeMultiplier}x`);
				}
				return [{
					type: "text",
					text: lines.join("\n")
				}];
			},
			presentationMeta(_args, value) {
				return {
					kind: "manage_watchlist",
					action: value.action,
					count: value.watchlists.length
				};
			}
		},
		async execute(args, exec) {
			exec.signal.throwIfAborted();
			let changedId = null;
			if (args.action === "upsert") {
				if (!args.watchlist) throw new Error("Cần truyền đối tượng watchlist khi action = upsert.");
				const id = args.watchlist.id.trim();
				if (!id) throw new Error("Mã watchlist (id) không được rỗng.");
				const name$1 = args.watchlist.name.trim();
				if (!name$1) throw new Error("Tên watchlist (name) không được rỗng.");
				const keywords = normalizeStringList(args.watchlist.keywords);
				if (keywords.length === 0) throw new Error("Danh sách từ khóa không được rỗng.");
				const existing = runtime.watchlists.getWatchlist(id);
				const excludeKeywords = args.watchlist.excludeKeywords !== void 0 ? normalizeStringList(args.watchlist.excludeKeywords) : existing?.excludeKeywords ? [...existing.excludeKeywords] : [];
				const rawSources = args.watchlist.sources ?? existing?.sources ?? runtime.config.enabledSources;
				const record = {
					id,
					name: name$1,
					keywords,
					excludeKeywords,
					sources: [...new Set(rawSources)],
					enabled: args.watchlist.enabled ?? existing?.enabled ?? true,
					crisisNegativeRatio: args.watchlist.crisisNegativeRatio ?? existing?.crisisNegativeRatio ?? runtime.config.crisisNegativeThreshold,
					crisisSpikeMultiplier: args.watchlist.crisisSpikeMultiplier ?? existing?.crisisSpikeMultiplier ?? runtime.config.crisisSpikeMultiplier
				};
				exec.signal.throwIfAborted();
				await runtime.watchlists.upsertWatchlist(record);
				changedId = record.id;
			} else if (args.action === "delete") {
				const id = args.watchlistId?.trim();
				if (!id) throw new Error("Cần truyền watchlistId khi action = delete.");
				exec.signal.throwIfAborted();
				changedId = await runtime.watchlists.deleteWatchlist(id) ? id : null;
			}
			return {
				action: args.action,
				changedId,
				watchlists: runtime.watchlists.listWatchlists()
			};
		}
	});
}

//#endregion
//#region src/tools/query-mentions.ts
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function assertValidIsoDate(value, fieldName) {
	const trimmed = value.trim();
	if (!ISO_DATE_RE.test(trimmed)) throw new Error(`Tham số '${fieldName}' không hợp lệ ('${value}'): yêu cầu định dạng YYYY-MM-DD.`);
	const [yearStr, monthStr, dayStr] = trimmed.split("-");
	const year = Number(yearStr);
	const month = Number(monthStr);
	const day = Number(dayStr);
	const probe = new Date(Date.UTC(year, month - 1, day));
	if (probe.getUTCFullYear() !== year || probe.getUTCMonth() + 1 !== month || probe.getUTCDate() !== day) throw new Error(`Tham số '${fieldName}' không phải ngày dương lịch hợp lệ ('${value}').`);
	return trimmed;
}
function createQueryMentionsTool(runtime) {
	return defineTool({
		name: "listening_query_mentions",
		description: "Truy vấn linh hoạt các bài báo và bài đăng MXH đã lưu trong SQLite theo ngày đăng gốc, kênh, sắc thái, mức khủng hoảng, chủ đề hoặc từ khóa FTS5.",
		environment: "independent",
		isConcurrencySafe: () => true,
		parameters: {
			dateFrom: {
				type: "string",
				description: "Ngày đăng gốc bắt đầu (YYYY-MM-DD, theo +07:00)."
			},
			dateTo: {
				type: "string",
				description: "Ngày đăng gốc kết thúc (YYYY-MM-DD, theo +07:00)."
			},
			channelType: {
				type: "string",
				enum: ["press", "social"],
				description: "Lọc theo kênh báo chí hoặc mạng xã hội."
			},
			sentiment: {
				type: "string",
				enum: [
					"positive",
					"neutral",
					"negative"
				],
				description: "Lọc theo sắc thái."
			},
			minCrisisLevel: {
				type: "integer",
				enum: [
					0,
					1,
					2,
					3
				],
				description: "Mức khủng hoảng tối thiểu (0–3)."
			},
			onlyRelevant: {
				type: "boolean",
				description: "Chỉ lấy bài đúng trọng tâm (is_relevant = 1)."
			},
			excludeOldRecycled: {
				type: "boolean",
				description: "Loại bỏ tin cũ đào lại (is_old_recycled = 0)."
			},
			topic: {
				type: "string",
				description: "Lọc theo nhóm chủ đề."
			},
			search: {
				type: "string",
				description: "Từ khóa tìm kiếm toàn văn FTS5."
			},
			limit: {
				type: "integer",
				description: "Số bài tối đa trả về (mặc định 30, tối đa 200)."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					stats: {
						type: "object",
						additionalProperties: false,
						required: true,
						properties: {
							totalMatched: {
								type: "integer",
								required: true
							},
							positive: {
								type: "integer",
								required: true
							},
							neutral: {
								type: "integer",
								required: true
							},
							negative: {
								type: "integer",
								required: true
							},
							pending: {
								type: "integer",
								required: true
							},
							maxCrisisLevel: {
								type: "integer",
								required: true
							}
						}
					},
					items: {
						type: "array",
						required: true,
						items: {
							type: "object",
							additionalProperties: false,
							properties: {
								id: {
									type: "string",
									required: true
								},
								title: {
									type: "string",
									required: true
								},
								publisher: {
									type: "string",
									required: true
								},
								publisherTier: {
									type: "integer",
									required: true
								},
								channelType: {
									type: "string",
									required: true
								},
								publishedDate: {
									type: "string",
									required: true
								},
								url: {
									type: "string",
									required: true
								},
								sentiment: {
									type: "string",
									required: true
								},
								crisisLevel: {
									type: "integer",
									required: true
								},
								topic: {
									type: "string",
									required: true
								},
								summary: {
									type: "string",
									required: true
								},
								readCount: {
									oneOf: [{ type: "integer" }, { type: "null" }],
									required: true
								},
								engagementTotal: {
									type: "integer",
									required: true
								},
								metricSource: {
									type: "string",
									required: true
								},
								isOldRecycled: {
									type: "boolean",
									required: true
								}
							}
						}
					}
				}
			},
			render(_args, value) {
				const s = value.stats;
				const lines = [`Tìm thấy ${s.totalMatched} bài khớp điều kiện (Tích cực: ${s.positive} | Trung lập: ${s.neutral} | Tiêu cực: ${s.negative} | Chờ phân tích: ${s.pending} | Mức khủng hoảng cao nhất: Cấp ${s.maxCrisisLevel}).`];
				for (const item of value.items.slice(0, 25)) {
					const metric = item.readCount !== null ? `Lượt đọc: ${item.readCount} (${item.metricSource})` : item.engagementTotal > 0 ? `Tương tác MXH: ${item.engagementTotal} (${item.metricSource})` : `Hạng đầu báo: Tier ${item.publisherTier} (${item.metricSource})`;
					lines.push(`- [${item.publishedDate}] [Cấp ${item.crisisLevel} | ${item.sentiment}] ${item.title} — ${item.publisher} (${metric})\n  ${item.summary || ""}\n  Link: ${item.url}`);
				}
				return [{
					type: "text",
					text: lines.join("\n")
				}];
			},
			presentationMeta(args, value) {
				return {
					kind: "query_mentions",
					filter: {
						dateFrom: args.dateFrom ?? null,
						dateTo: args.dateTo ?? null,
						search: args.search ?? null
					},
					stats: value.stats,
					items: value.items.slice(0, 20).map((item) => ({
						id: item.id,
						title: item.title,
						publisher: item.publisher,
						publisherTier: item.publisherTier,
						channelType: item.channelType,
						publishedDate: item.publishedDate,
						url: item.url,
						sentiment: item.sentiment,
						crisisLevel: item.crisisLevel,
						topic: item.topic,
						summary: item.summary,
						readCount: item.readCount,
						engagementTotal: item.engagementTotal,
						metricSource: item.metricSource
					}))
				};
			}
		},
		async execute(args, exec) {
			exec.signal.throwIfAborted();
			const dateFrom = args.dateFrom !== void 0 ? assertValidIsoDate(args.dateFrom, "dateFrom") : void 0;
			const dateTo = args.dateTo !== void 0 ? assertValidIsoDate(args.dateTo, "dateTo") : void 0;
			const result = runtime.repo.query({
				dateFrom,
				dateTo,
				channelType: args.channelType,
				sentiment: args.sentiment,
				minCrisisLevel: args.minCrisisLevel,
				onlyRelevant: args.onlyRelevant,
				excludeOldRecycled: args.excludeOldRecycled,
				topic: args.topic,
				search: args.search,
				limit: args.limit ?? 30
			});
			return {
				stats: result.stats,
				items: result.items.map((m) => ({
					id: m.id,
					title: m.title,
					publisher: m.publisher,
					publisherTier: m.publisherTier,
					channelType: m.channelType,
					publishedDate: m.publishedDate,
					url: m.url,
					sentiment: m.sentiment ?? "pending",
					crisisLevel: m.crisisLevel,
					topic: m.topic ?? "",
					summary: m.summary ?? m.content.slice(0, 200),
					readCount: m.readCount,
					engagementTotal: m.engagementTotal,
					metricSource: m.metricSource,
					isOldRecycled: m.isOldRecycled
				}))
			};
		}
	});
}

//#endregion
//#region src/tools/save-analysis.ts
function createSaveAnalysisTool(runtime) {
	return defineTool({
		name: "listening_save_analysis",
		description: "Lưu kết quả lọc ngữ nghĩa và chấm điểm khủng hoảng của AI (isRelevant, isOldRecycled, sentiment, crisisLevel, topic, summary) ngược vào SQLite.",
		environment: "independent",
		parameters: { items: {
			type: "array",
			required: true,
			description: "Danh sách kết quả phân tích cho từng bài viết.",
			items: {
				type: "object",
				additionalProperties: false,
				properties: {
					id: {
						type: "string",
						required: true
					},
					isRelevant: {
						type: "boolean",
						required: true
					},
					isOldRecycled: {
						type: "boolean",
						required: true
					},
					sentiment: {
						type: "string",
						enum: [
							"positive",
							"neutral",
							"negative"
						],
						required: true
					},
					crisisLevel: {
						type: "integer",
						enum: [
							0,
							1,
							2,
							3
						],
						required: true
					},
					topic: {
						type: "string",
						required: true
					},
					eventClusterId: { type: "string" },
					summary: {
						type: "string",
						required: true
					}
				}
			}
		} },
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					updated: {
						type: "integer",
						required: true
					},
					highCrisisIds: {
						type: "array",
						items: { type: "string" },
						required: true
					}
				}
			},
			render(_args, value) {
				const parts = [`Đã lưu kết quả phân tích ngữ nghĩa cho ${value.updated} bài viết.`];
				if (value.highCrisisIds.length > 0) parts.push(`⚠️ Phát hiện ${value.highCrisisIds.length} bài có mức khủng hoảng Cấp 2–3: ${value.highCrisisIds.join(", ")}. Cân nhắc gọi listening_send_alert.`);
				return [{
					type: "text",
					text: parts.join("\n")
				}];
			},
			presentationMeta(_args, value) {
				return {
					kind: "save_analysis",
					updated: value.updated,
					highCrisisIds: value.highCrisisIds
				};
			}
		},
		async execute(args, exec) {
			exec.signal.throwIfAborted();
			const normalized = args.items.map((item) => ({
				id: item.id,
				isRelevant: item.isRelevant,
				isOldRecycled: item.isOldRecycled,
				sentiment: item.sentiment,
				crisisLevel: item.crisisLevel,
				topic: item.topic.trim() || "chưa phân loại",
				eventClusterId: item.eventClusterId,
				summary: item.summary.trim()
			}));
			exec.signal.throwIfAborted();
			return runtime.repo.saveAnalysis(normalized);
		}
	});
}

//#endregion
//#region src/tools/index.ts
function createListeningTools(runtime) {
	return [
		createFetchMentionsTool(runtime),
		createEnrichArticleTool(runtime),
		createSaveAnalysisTool(runtime),
		createQueryMentionsTool(runtime),
		createDailyPressReportTool(runtime),
		createManageWatchlistTool(runtime),
		createSendAlertTool(runtime)
	];
}
function registerListeningTools(ctx, runtime) {
	for (const tool of createListeningTools(runtime)) ctx.tools.register(tool);
}

//#endregion
//#region src/index.ts
const name = "gaip-social-listening";
const inject = ["tools"];
const Config = Schema.object({
	apifyTokenEnv: Schema.string().default("APIFY_API_TOKEN"),
	smccKeyEnv: Schema.string().default("SMCC_API_KEY"),
	socialheatKeyEnv: Schema.string().default("SOCIALHEAT_API_KEY"),
	webhookUrlEnv: Schema.string().default("CRISIS_WEBHOOK_URL"),
	pollIntervalMinutes: Schema.number().min(1).max(1440).default(15),
	enableBackgroundPoller: Schema.boolean().default(false),
	crisisNegativeThreshold: Schema.number().min(0).max(1).default(.35),
	crisisSpikeMultiplier: Schema.number().min(1).max(20).default(2.5),
	enabledSources: Schema.array(Schema.union([
		Schema.const("rss_news"),
		Schema.const("apify"),
		Schema.const("smcc"),
		Schema.const("socialheat")
	])).default(["rss_news", "apify"]),
	apifyActorIds: Schema.array(Schema.string()).default([]),
	smccBaseUrl: Schema.string().default(""),
	socialheatBaseUrl: Schema.string().default(""),
	dataDir: Schema.string().default("")
});
async function apply(ctx, config) {
	const repo = new SqliteMentionRepository(config.dataDir && config.dataDir.trim().length > 0 ? join(config.dataDir.trim(), "mentions.db") : dshPath("data", "gaip-social-listening", "mentions.db"));
	ctx.effect(() => () => {
		repo.close();
	}, "gaip-social-listening: sqlite repo");
	const watchlists = await openWatchlistStore(ctx);
	ctx.effect(() => () => watchlists.close(), "gaip-social-listening: watchlist store");
	const runtime = {
		ctx,
		config,
		repo,
		watchlists,
		adapters: {
			rss_news: new RssNewsAdapter(),
			apify: new ApifyAdapter(ctx, config),
			smcc: new SmccAdapter(ctx, config),
			socialheat: new SocialHeatAdapter(ctx, config)
		},
		fetchImpl: fetch
	};
	registerListeningTools(ctx, runtime);
	ctx.inject(["skills"], (subCtx) => {
		registerListeningSkills(subCtx);
	});
	startBackgroundPoller(runtime);
}

//#endregion
export { Config, apply, inject, name };