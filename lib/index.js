import { dirname, join, sep } from "node:path";
import { dshPath } from "@deepseek-ai/dsh-home-paths";
import Schema from "@deepseek-ai/schemastery";
import { credentialRef, resolveCredentialRef } from "@deepseek-ai/dsh-credentials";
import { createHash, randomUUID } from "node:crypto";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";
import { defineTool } from "@deepseek-ai/dsh-tools";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { hostname } from "node:os";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

//#region src/pipeline/normalize.ts
const VN_OFFSET_MS = 420 * 60 * 1e3;
const CLUSTER_WINDOW_MS = 2880 * 60 * 1e3;
const MAX_CLUSTER_LOOKBACK_MS = 840 * 60 * 60 * 1e3;
const FUTURE_DRIFT_MS = 1440 * 60 * 1e3;
const CLUSTER_SUMMARY_MAX_CHARS = 240;
const DEFAULT_CLUSTER_TITLE_THRESHOLD = .6;
const DEFAULT_CLUSTER_COMBINED_THRESHOLD = .48;
const CLUSTER_DISTINCTIVE_COVERAGE_THRESHOLD = .55;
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
const GENERIC_CLUSTER_TOKENS = new Set([
	"sun",
	"group",
	"world",
	"tập",
	"đoàn",
	"phú",
	"quốc",
	"việt",
	"nam",
	"an",
	"giang",
	"đà",
	"nẵng",
	"apec",
	"dự",
	"án",
	"du",
	"lịch",
	"viết",
	"đưa",
	"đề",
	"cập",
	"trực",
	"tiếp",
	"liên",
	"quan"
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
	const cleaned = title.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/).filter((token) => (token.length >= 2 || /^\d+$/.test(token)) && !STOP_WORDS.has(token));
	return new Set(cleaned);
}
function cleanSummaryForClustering(summary) {
	if (!summary) return "";
	let text = summary.normalize("NFC").trim();
	if (!text) return "";
	text = text.replace(/^Báo\s+[^(\n]{1,40}\(Tier\s*\d\)\s*đưa\s*tin(?:\s+vụ\s+việc)?\s*/i, "").replace(/^Báo\s+[^\n:,.;]{1,35}\s+đưa\s*tin(?:\s+vụ\s+việc)?\s*/i, "").replace(/^Cơ\s*quan\s*chức\s*năng\s*/i, "").replace(/^Bài\s+(?:viết|báo)\s+(?:đưa\s+tin|thông\s+tin|đề\s+cập(?:\s+đến)?|nhắc\s+đến|phản\s+ánh|so\s+sánh|nêu|giới\s+thiệu)\s*/i, "").replace(/[\s,;(–-]*(?:là\s+tin\s+[^,.;)\n]{1,40}\s+)?(?:không|chưa)\s+(?:đề\s+cập|nêu|liên\s+quan|có\s+thông\s+tin)[^.\n]*\.?\)?\s*$/i, "").trim();
	return text.slice(0, CLUSTER_SUMMARY_MAX_CHARS);
}
function canonicalizeClusterText(text) {
	let normalized = text.normalize("NFC").toLowerCase();
	if (/\b(?:trái\s+phép|hết\s+thị\s+thực)\b/u.test(normalized)) normalized = normalized.replace(/\btuyển\s+dụng\b/gu, "tổ chức").replace(/\b(?:tuyển|thuê)\b/gu, "tổ chức").replace(/\bcông\s+dân\b/gu, "lao động");
	return normalized;
}
function tokenizeClusterText(article) {
	const cleanedSummary = cleanSummaryForClustering(article.summary);
	return tokenizeTitle(canonicalizeClusterText(cleanedSummary ? `${article.title} ${cleanedSummary}` : article.title));
}
function countIntersection(setA, setB) {
	const [smaller, larger] = setA.size <= setB.size ? [setA, setB] : [setB, setA];
	let count = 0;
	for (const token of smaller) if (larger.has(token)) count += 1;
	return count;
}
function diceFromSets(setA, setB) {
	if (setA.size < 3 || setB.size < 3) return 0;
	const intersection = countIntersection(setA, setB);
	const denom = setA.size + setB.size;
	return denom === 0 ? 0 : 2 * intersection / denom;
}
function extractDistinctiveTokens(tokens) {
	const out = /* @__PURE__ */ new Set();
	for (const token of tokens) if (!GENERIC_CLUSTER_TOKENS.has(token)) out.add(token);
	return out;
}
function precomputeClusterArticle(article) {
	const ts = Date.parse(article.publishedAt);
	const titleTokens = tokenizeTitle(article.title);
	const titleDistinctiveTokens = extractDistinctiveTokens(titleTokens);
	const combinedTokens = tokenizeClusterText(article);
	return {
		ts,
		titleTokens,
		titleDistinctiveTokens,
		combinedTokens,
		distinctiveTokens: extractDistinctiveTokens(combinedTokens)
	};
}
function areSamePrecomputedArticles(a, b, threshold = DEFAULT_CLUSTER_TITLE_THRESHOLD) {
	if (Number.isNaN(a.ts) || Number.isNaN(b.ts)) return false;
	if (Math.abs(a.ts - b.ts) > CLUSTER_WINDOW_MS) return false;
	if (countIntersection(a.titleDistinctiveTokens, b.titleDistinctiveTokens) < 2) return false;
	const sharedDistinctive = countIntersection(a.distinctiveTokens, b.distinctiveTokens);
	if (sharedDistinctive < 3) return false;
	if (diceFromSets(a.titleTokens, b.titleTokens) >= threshold && sharedDistinctive >= 3) return true;
	const combinedThreshold = Math.max(DEFAULT_CLUSTER_COMBINED_THRESHOLD, threshold - (DEFAULT_CLUSTER_TITLE_THRESHOLD - DEFAULT_CLUSTER_COMBINED_THRESHOLD));
	const combinedDice = diceFromSets(a.combinedTokens, b.combinedTokens);
	if (combinedDice >= combinedThreshold && sharedDistinctive >= 4) return true;
	const minDist = Math.min(a.distinctiveTokens.size, b.distinctiveTokens.size);
	if (sharedDistinctive >= 5 && minDist > 0 && sharedDistinctive / minDist >= CLUSTER_DISTINCTIVE_COVERAGE_THRESHOLD && combinedDice >= .42) return true;
	return false;
}
function makeClusterId(seed) {
	return `evt-${createHash("sha256").update(seed).digest("hex").slice(0, 10)}`;
}
var DisjointSet = class {
	parent;
	constructor(size) {
		this.parent = Array.from({ length: size }, (_, i) => i);
	}
	find(x) {
		let root = x;
		while (this.parent[root] !== root) root = this.parent[root];
		let curr = x;
		while (curr !== root) {
			const next = this.parent[curr];
			this.parent[curr] = root;
			curr = next;
		}
		return root;
	}
	union(a, b) {
		const ra = this.find(a);
		const rb = this.find(b);
		if (ra !== rb) this.parent[rb] = ra;
	}
};
/**
* Compute the lookback `windowStartIso` for querying recent cluster candidates before
* `assignEventClusters`. Uses `min(now, earliest valid publishedAt in records) - 48h`,
* capped at 35 days before `now` so multi-day backfills cluster against contemporaneous rows.
*/
function computeClusterWindowStartIso(records, now = /* @__PURE__ */ new Date()) {
	const nowMs = now.getTime();
	let earliestMs = nowMs;
	for (const r of records) {
		const ts = Date.parse(r.publishedAt);
		if (Number.isFinite(ts) && ts < earliestMs) earliestMs = ts;
	}
	const minAllowedMs = nowMs - MAX_CLUSTER_LOOKBACK_MS;
	const targetMs = Math.max(minAllowedMs, earliestMs - CLUSTER_WINDOW_MS);
	return toVietnamIso(new Date(targetMs)).iso;
}
/**
* Group articles describing the same event within a 48-hour window into one `eventClusterId`
* using Union-Find (connected components) across `recentCandidates` and incoming `records`.
*/
function assignEventClusters(records, recentCandidates = [], threshold = DEFAULT_CLUSTER_TITLE_THRESHOLD) {
	if (records.length === 0) return records;
	const candidateCount = recentCandidates.length;
	const totalCount = candidateCount + records.length;
	const dsu = new DisjointSet(totalCount);
	const precomputed = [];
	const firstIndexByClusterId = /* @__PURE__ */ new Map();
	for (let i = 0; i < candidateCount; i += 1) {
		const c = recentCandidates[i];
		precomputed.push(precomputeClusterArticle(c));
		const cid = c.eventClusterId?.trim();
		if (cid) {
			const existing = firstIndexByClusterId.get(cid);
			if (existing !== void 0) dsu.union(existing, i);
			else firstIndexByClusterId.set(cid, i);
		}
	}
	for (let r = 0; r < records.length; r += 1) {
		const idx = candidateCount + r;
		const rec = records[r];
		precomputed.push(precomputeClusterArticle(rec));
		const cid = rec.eventClusterId?.trim();
		if (cid) {
			const existing = firstIndexByClusterId.get(cid);
			if (existing !== void 0) dsu.union(existing, idx);
			else firstIndexByClusterId.set(cid, idx);
		}
	}
	for (let j = candidateCount; j < totalCount; j += 1) {
		const pj = precomputed[j];
		if (Number.isNaN(pj.ts)) continue;
		for (let i = 0; i < j; i += 1) {
			if (dsu.find(i) === dsu.find(j)) continue;
			if (areSamePrecomputedArticles(precomputed[i], pj, threshold)) dsu.union(i, j);
		}
	}
	const componentMembers = /* @__PURE__ */ new Map();
	for (let i = 0; i < totalCount; i += 1) {
		const root = dsu.find(i);
		const arr = componentMembers.get(root);
		if (arr) arr.push(i);
		else componentMembers.set(root, [i]);
	}
	for (const members of componentMembers.values()) {
		const recordIndices = members.filter((idx) => idx >= candidateCount);
		if (recordIndices.length === 0) continue;
		let chosenClusterId = null;
		for (const idx of members) if (idx < candidateCount) {
			const c = recentCandidates[idx];
			chosenClusterId = c.eventClusterId?.trim() || makeClusterId(`${c.id}:${c.title}`);
			break;
		}
		if (!chosenClusterId) for (const idx of recordIndices) {
			const existing = records[idx - candidateCount].eventClusterId?.trim();
			if (existing) {
				chosenClusterId = existing;
				break;
			}
		}
		if (!chosenClusterId) {
			const firstRec = records[recordIndices[0] - candidateCount];
			chosenClusterId = makeClusterId(`${firstRec.publishedDate}:${firstRec.title}`);
		}
		for (const idx of recordIndices) records[idx - candidateCount].eventClusterId = chosenClusterId;
	}
	return records;
}
/**
* Consolidate stored mentions into unified event clusters using Union-Find.
* Preserves existing `eventClusterId` groupings while merging separate clusters whose articles
* satisfy `areSameEventArticles`, choosing a deterministic representative `clusterId`.
*/
function consolidateMentionClusters(mentions, options) {
	const result = /* @__PURE__ */ new Map();
	if (mentions.length === 0) return result;
	const threshold = options?.threshold ?? DEFAULT_CLUSTER_TITLE_THRESHOLD;
	const preferred = options?.preferredClusterIds;
	const dsu = new DisjointSet(mentions.length);
	const precomputed = [];
	const firstByClusterId = /* @__PURE__ */ new Map();
	for (let i = 0; i < mentions.length; i += 1) {
		const m = mentions[i];
		precomputed.push(precomputeClusterArticle(m));
		const cid = m.eventClusterId?.trim();
		if (cid) {
			const existing = firstByClusterId.get(cid);
			if (existing !== void 0) dsu.union(existing, i);
			else firstByClusterId.set(cid, i);
		}
	}
	for (let i = 0; i < mentions.length; i += 1) {
		const pi = precomputed[i];
		if (Number.isNaN(pi.ts)) continue;
		for (let j = i + 1; j < mentions.length; j += 1) {
			if (dsu.find(i) === dsu.find(j)) continue;
			if (areSamePrecomputedArticles(pi, precomputed[j], threshold)) dsu.union(i, j);
		}
	}
	const components = /* @__PURE__ */ new Map();
	for (let i = 0; i < mentions.length; i += 1) {
		const root = dsu.find(i);
		const arr = components.get(root);
		if (arr) arr.push(mentions[i]);
		else components.set(root, [mentions[i]]);
	}
	for (const items of components.values()) {
		const counts = /* @__PURE__ */ new Map();
		for (const m of items) {
			const cid = m.eventClusterId?.trim();
			if (cid) counts.set(cid, (counts.get(cid) ?? 0) + 1);
		}
		let chosenId = null;
		if (preferred && counts.size > 0) {
			let bestCount = -1;
			for (const [cid, count] of counts.entries()) if (preferred.has(cid) && count > bestCount) {
				chosenId = cid;
				bestCount = count;
			}
		}
		if (!chosenId && counts.size > 0) {
			let bestCount = -1;
			for (const [cid, count] of counts.entries()) if (count > bestCount) {
				chosenId = cid;
				bestCount = count;
			}
		}
		if (!chosenId) chosenId = items[0].id;
		result.set(chosenId, items);
	}
	return result;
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
const APIFY_PREFLIGHT_TIMEOUT_MS = 1e4;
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
		const skip = (warning) => ({
			source: this.source,
			items: [],
			skipped: true,
			warning
		});
		if (!this.config.apifyManualEnabled || req.apifyManual !== true) return skip("Apify chỉ chạy thủ công khi quản trị viên đã bật và yêu cầu xác nhận rõ nguồn Apify.");
		const maxCharge = this.config.apifyMaxChargeUsd;
		const timeout = this.config.apifyTimeoutSecs;
		const maxItems = this.config.apifyMaxItems;
		if (typeof maxCharge !== "number" || !Number.isFinite(maxCharge) || maxCharge <= 0 || maxCharge > 5 || !Number.isInteger(timeout) || timeout < 1 || timeout > 120 || !Number.isInteger(maxItems) || maxItems < 1 || maxItems > 100) return skip("Chưa cấu hình giới hạn Apify hợp lệ.");
		const token = await resolveCredentialRef(this.ctx, credentialRef(this.config.apifyTokenEnv));
		if (!token) return {
			source: this.source,
			items: [],
			skipped: true,
			warning: `Chưa cấu hình ${this.config.apifyTokenEnv}; đã bỏ qua nguồn Apify (vẫn chạy các nguồn khác).`
		};
		const actorIds = this.config.apifyActorIds.length > 0 ? this.config.apifyActorIds : [...DEFAULT_APIFY_ACTORS];
		if (actorIds.length !== 1 || !/^[\w-]+[~/][\w-]+$/.test(actorIds[0])) return skip("Cấu hình đúng một Apify Actor trước khi chạy.");
		const actorId = normalizeActorId(actorIds[0]);
		const headers = { authorization: `Bearer ${token}` };
		const preflightSignal = req.signal ? AbortSignal.any([req.signal, AbortSignal.timeout(APIFY_PREFLIGHT_TIMEOUT_MS)]) : AbortSignal.timeout(APIFY_PREFLIGHT_TIMEOUT_MS);
		let pricingModel;
		try {
			const account = await this.fetchImpl("https://api.apify.com/v2/users/me", {
				headers,
				signal: preflightSignal
			});
			if (!account.ok) return skip("Không xác minh được gói Apify Free.");
			const user = await account.json();
			if (user.data?.plan?.tier !== "FREE" || user.data.plan.monthlyBasePriceUsd !== 0 || user.data.isPaying !== false) return skip("Tài khoản Apify không được xác nhận là gói Free.");
			const actor = await this.fetchImpl(`https://api.apify.com/v2/acts/${encodeURIComponent(actorId)}`, {
				headers,
				signal: preflightSignal
			});
			if (!actor.ok) return skip("Không xác minh được giá Apify Actor.");
			const records = (await actor.json()).data?.pricingInfos;
			if (!Array.isArray(records) || records.length === 0 || records.some((p) => typeof p.startedAt !== "string" || !Number.isFinite(Date.parse(p.startedAt)))) return skip("Không xác minh được giá Apify Actor.");
			const active = records.filter((p) => Date.parse(p.startedAt) <= Date.now()).sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt));
			if (active.length === 0 || active.length > 1 && active[0].startedAt === active[1].startedAt || typeof active[0].pricingModel !== "string") return skip("Không xác minh được giá Apify Actor.");
			pricingModel = active[0].pricingModel;
			if (![
				"FREE",
				"PAY_PER_EVENT",
				"PRICE_PER_DATASET_ITEM"
			].includes(pricingModel)) return skip("Loại giá Apify Actor chưa được hỗ trợ.");
		} catch {
			return skip("Không xác minh được tài khoản hoặc giá Apify Actor.");
		}
		const now = /* @__PURE__ */ new Date();
		const cutoffMs = now.getTime() - req.sinceHours * 3600 * 1e3;
		const exclude = req.excludeKeywords ?? [];
		const items = [];
		const warnings = [];
		const perActorLimit = Math.min(req.limit, maxItems);
		for (const rawActorId of actorIds) {
			if (req.signal?.aborted) break;
			const actorId$1 = normalizeActorId(rawActorId);
			const params = new URLSearchParams({
				limit: String(perActorLimit),
				timeout: String(timeout),
				restartOnError: "false"
			});
			if (pricingModel === "PAY_PER_EVENT" || pricingModel === "PRICE_PER_DATASET_ITEM") params.set("maxTotalChargeUsd", String(maxCharge));
			if (pricingModel === "PRICE_PER_DATASET_ITEM") params.set("maxItems", String(perActorLimit));
			const endpoint = `https://api.apify.com/v2/acts/${encodeURIComponent(actorId$1)}/run-sync-get-dataset-items?${params}`;
			const timeoutController = new AbortController();
			const timer = setTimeout(() => timeoutController.abort(), (timeout + 15) * 1e3);
			const signal = req.signal ? AbortSignal.any([req.signal, timeoutController.signal]) : timeoutController.signal;
			try {
				const res = await this.fetchImpl(endpoint, {
					method: "POST",
					signal,
					headers: {
						authorization: `Bearer ${token}`,
						"content-type": "application/json"
					},
					body: JSON.stringify(buildActorInputBody(actorId$1, req.keywords, perActorLimit))
				});
				if (!res.ok) {
					warnings.push(`Apify actor ${actorId$1}: HTTP ${res.status}`);
					continue;
				}
				const payload = await res.json();
				if (!Array.isArray(payload)) continue;
				for (const row of payload) {
					if (!row || typeof row !== "object") continue;
					const mappedItems = mapApifyDatasetItems(row, actorId$1);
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
				warnings.push(`Apify actor ${actorId$1}: không xác định được kết quả; kiểm tra Apify trước khi chạy lại.`);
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
const MAX_REDIRECTS$1 = 5;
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
		for (let hop = 0; hop <= MAX_REDIRECTS$1; hop++) {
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
				if (hop === MAX_REDIRECTS$1) throw new Error(`Quá số lần chuyển hướng tối đa (${MAX_REDIRECTS$1}) khi tải bài viết.`);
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
function normalizeForMatch$1(text) {
	return text.toLowerCase().normalize("NFC");
}
function escapeRegExp$2(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function containsWholeToken(normalizedHaystack, token) {
	if (!token) return false;
	return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegExp$2(token)}(?=$|[^\\p{L}\\p{N}])`, "u").test(normalizedHaystack);
}
function containsWholePhrase(normalizedHaystack, words) {
	if (words.length === 0) return false;
	const body = words.map(escapeRegExp$2).join("\\s+");
	return new RegExp(`(?:^|[^\\p{L}\\p{N}])${body}(?=$|[^\\p{L}\\p{N}])`, "u").test(normalizedHaystack);
}
/**
* Matches a single keyword, 2-word brand/entity phrase, or 3+ word contextual incident phrase
* against normalized text:
* - 1-word and 2-word keywords (e.g. `"Sun Group"`, `"Phú Quốc"`, `"APEC 2027"`): require
*   an exact contiguous phrase match with whole-word boundaries so `"Sun Group"` never falsely
*   matches `"Sun Art ... Vingroup"` or `"Samsung ... group"`.
* - 3+ word contextual phrases (e.g. `"Phú Quốc chặt chém"`, `"khởi tố Bangladesh Phú Quốc"`):
*   match if EITHER the contiguous phrase appears OR all meaningful tokens appear in any order
*   as whole words.
*/
function matchesKeywordPhrase(normalizedHaystack, rawKeyword) {
	const needle = normalizeForMatch$1(rawKeyword.replace(/\bwhen:\d+[dhmy]\b/gi, "").replace(/^["']+|["']+$/g, "").trim());
	if (!needle) return false;
	const words = needle.replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/).filter(Boolean);
	if (words.length === 0) return false;
	if (containsWholePhrase(normalizedHaystack, words)) return true;
	if (words.length <= 2) return false;
	const meaningfulTokens = words.filter((t) => t.length >= 2);
	if (meaningfulTokens.length === 0) return false;
	return meaningfulTokens.every((tok) => containsWholeToken(normalizedHaystack, tok));
}
function matchesKeywords(item, keywords, excludeKeywords) {
	const haystack = normalizeForMatch$1(`${item.title} ${item.content}`);
	for (const ex of excludeKeywords) {
		const needle = normalizeForMatch$1(ex.trim());
		if (needle.length > 0 && haystack.includes(needle)) return false;
	}
	if (keywords.length === 0) return true;
	return keywords.some((kw) => matchesKeywordPhrase(haystack, kw));
}
function buildGoogleNewsRssUrl(keyword) {
	const trimmed = keyword.trim();
	const hasOperatorsOrQuotes = /["']|\b(?:OR|AND)\b|\b(?:when|site|intitle|inurl):/i.test(trimmed);
	const words = trimmed.split(/\s+/).filter(Boolean);
	const query = !hasOperatorsOrQuotes && words.length === 2 ? `"${trimmed}"` : trimmed;
	return `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=vi&gl=VN&ceid=VN:vi`;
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
//#region src/format-date.ts
/** Appended to every AI system prompt and chat prompt that produces Vietnamese prose. */
const AI_DATE_INSTRUCTION = "- Ghi mọi ngày tháng theo định dạng Việt Nam dd/MM/yyyy (ví dụ 08/12/2026); tuyệt đối không dùng dạng YYYY-MM-DD trong văn bản. Giữ nguyên các URL.";
const ISO_DATE_OR_PROTECTED = /((?:https?:\/\/|www\.)[^\s<>"']+|\]\([^)\s]*\)|<\/?[a-zA-Z!][^<>]*>)|(?<![\w\-/\\.%#?&])(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:[T ]([01]\d|2[0-3]):([0-5]\d)(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?(?![\w\-/]|\.\w)/g;
const VIETNAM_OFFSET_MS = 7 * 36e5;
/**
* Rewrite ISO dates inside display text as `dd/MM/yyyy`, and ISO timestamps as
* `dd/MM/yyyy HH:mm` in Vietnam time. URLs, link targets, HTML tags, ids and file names are kept.
*/
function formatIsoDatesInText(text) {
	return text.replace(ISO_DATE_OR_PROTECTED, (match, kept, year, month, day, hour, minute, zone) => {
		if (kept !== void 0) return kept;
		if (hour === void 0) return `${day}/${month}/${year}`;
		if (zone === void 0 || zone === "+07:00" || zone === "+0700") return `${day}/${month}/${year} ${hour}:${minute}`;
		const ms = Date.parse(match);
		if (!Number.isFinite(ms)) return match;
		const vn = new Date(ms + VIETNAM_OFFSET_MS).toISOString();
		return `${vn.slice(8, 10)}/${vn.slice(5, 7)}/${vn.slice(0, 4)} ${vn.slice(11, 16)}`;
	});
}
const MACHINE_KEY = /^(?:id|kind|url)$|(?:Id|Ids|Url|At|Date)$/;
/** Copy of `value` with {@link formatIsoDatesInText} applied to every string outside machine fields. */
function formatIsoDatesDeep(value) {
	if (typeof value === "string") return formatIsoDatesInText(value);
	if (Array.isArray(value)) return value.map((item) => formatIsoDatesDeep(item));
	if (value === null || typeof value !== "object") return value;
	return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, MACHINE_KEY.test(key) ? item : formatIsoDatesDeep(item)]));
}

//#endregion
//#region src/types.ts
const mentionSourceSchema = z.enum([
	"rss_news",
	"apify",
	"smcc",
	"socialheat"
]);
const channelTypeSchema = z.enum(["press", "social"]);
const publisherTierSchema = z.union([
	z.literal(1),
	z.literal(2),
	z.literal(3)
]);
const mediaTypeSchema = z.enum([
	"none",
	"image",
	"video",
	"mixed"
]);
const metricSourceSchema = z.enum([
	"smcc_views",
	"socialheat_reach",
	"social_engagement_proxy",
	"unavailable"
]);
const analysisStatusSchema = z.enum([
	"pending",
	"analyzed",
	"skipped"
]);
const sentimentSchema = z.enum([
	"positive",
	"neutral",
	"negative"
]);
const crisisLevelSchema = z.union([
	z.literal(0),
	z.literal(1),
	z.literal(2),
	z.literal(3)
]);
const storageModeSchema = z.enum([
	"auto",
	"gcp",
	"local"
]);
const storageBackendStatusSchema = z.object({
	mode: z.enum(["gcp", "local"]),
	mentionsBackend: z.enum(["bigquery", "sqlite"]),
	workflowBackend: z.enum([
		"firestore",
		"bigquery",
		"local"
	]),
	gcpProjectId: z.string().optional(),
	bigQueryDataset: z.string().optional(),
	fallbackReason: z.string().optional()
});
const socialCareTagSchema = z.enum([
	"normal",
	"real_customer",
	"seeding_suspect",
	"rumor"
]);
const handledStatusSchema = z.enum([
	"new",
	"in_progress",
	"handled",
	"ignored"
]);
const caseStatusSchema = z.enum([
	"new",
	"verifying",
	"pending_approval",
	"mitigating",
	"resolved"
]);
const socialCareChannelSchema = z.enum([
	"facebook",
	"tiktok",
	"youtube",
	"press"
]);
const socialCareReplyStyleSchema = z.enum([
	"public_concise",
	"empathetic_inbox",
	"neutral_fact"
]);
const ChecklistActionKindSchema = z.enum([
	"create_watchlist",
	"exec_brief",
	"verify_email",
	"cskh_faq",
	"generic_task"
]);
const ChecklistActionOutputSchema = z.object({
	kind: ChecklistActionKindSchema,
	checklistItemId: z.string().min(1),
	dept: z.string(),
	title: z.string().min(1),
	summary: z.string(),
	contentMarkdown: z.string(),
	copyText: z.string(),
	emailSubject: z.string().optional(),
	faqItems: z.array(z.object({
		question: z.string().min(1),
		answer: z.string().min(1)
	})).optional(),
	watchlistCreated: z.object({
		id: z.string().min(1),
		name: z.string().min(1),
		keywords: z.array(z.string()),
		fetchedCount: z.number().int().min(0),
		insertedCount: z.number().int().min(0)
	}).optional(),
	generatedAt: z.string().min(1)
});
const SpreadRadarTrendSchema = z.enum([
	"calm",
	"rising",
	"surging"
]);
const SpreadRadarMentionSchema = z.object({
	id: z.string().min(1),
	title: z.string(),
	url: z.string(),
	sourceName: z.string(),
	channel: channelTypeSchema,
	tier: publisherTierSchema,
	sentiment: sentimentSchema.nullable(),
	publishedDate: z.string(),
	alreadyLinked: z.boolean(),
	snippet: z.string().optional()
});
const SpreadRadarResultSchema = z.object({
	caseId: z.string().min(1),
	scannedAt: z.string().min(1),
	keywordsUsed: z.array(z.string()),
	totalRelated: z.number().int().min(0),
	alreadyLinkedCount: z.number().int().min(0),
	newlyDiscoveredCount: z.number().int().min(0),
	tierBreakdown: z.object({
		tier1: z.number().int().min(0),
		tier2: z.number().int().min(0),
		tier3: z.number().int().min(0)
	}),
	channelBreakdown: z.object({
		press: z.number().int().min(0),
		social: z.number().int().min(0)
	}),
	trend: SpreadRadarTrendSchema,
	trendReason: z.string(),
	matchedMentions: z.array(SpreadRadarMentionSchema)
});
const aiActionKindSchema = z.enum([
	"crisis_pack",
	"social_care_reply",
	"opportunity_brief",
	"triage_batch",
	"checklist_action"
]);
const mentionRecordSchema = z.object({
	id: z.string().min(1),
	source: mentionSourceSchema,
	channelType: channelTypeSchema,
	publisher: z.string(),
	publisherTier: publisherTierSchema,
	url: z.string(),
	canonicalUrl: z.string(),
	title: z.string(),
	content: z.string(),
	mediaType: mediaTypeSchema,
	mediaText: z.string(),
	publishedAt: z.string(),
	publishedDate: z.string(),
	dateUncertain: z.boolean(),
	collectedAt: z.string(),
	readCount: z.number().nullable(),
	engagementTotal: z.number(),
	metricSource: metricSourceSchema,
	analysisStatus: analysisStatusSchema,
	isRelevant: z.boolean().nullable(),
	isOldRecycled: z.boolean(),
	sentiment: sentimentSchema.nullable(),
	crisisLevel: crisisLevelSchema,
	topic: z.string().nullable(),
	eventClusterId: z.string().nullable(),
	summary: z.string().nullable()
});
const watchlistRecordSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	keywords: z.array(z.string().min(1)).min(1),
	excludeKeywords: z.array(z.string()),
	sources: z.array(mentionSourceSchema),
	enabled: z.boolean(),
	crisisNegativeRatio: z.number().min(0).max(1),
	crisisSpikeMultiplier: z.number().min(1)
});
const alertHistoryRecordSchema = z.object({
	alertId: z.string().min(1),
	clusterId: z.string().min(1),
	level: crisisLevelSchema,
	title: z.string().min(1),
	summary: z.string(),
	sentAt: z.string().min(1),
	channel: z.enum([
		"in_app",
		"webhook",
		"in_app+webhook"
	]),
	dedupKey: z.string().min(1),
	mentionIds: z.array(z.string()),
	readAt: z.string().optional()
});
const labelOverrideSchema = z.object({
	mentionId: z.string().min(1),
	isRelevant: z.boolean().optional(),
	isOldRecycled: z.boolean().optional(),
	sentiment: sentimentSchema.optional(),
	crisisLevel: crisisLevelSchema.optional(),
	topic: z.string().optional(),
	summary: z.string().optional(),
	socialCareTag: socialCareTagSchema.optional(),
	handledStatus: handledStatusSchema.optional(),
	userOverridden: z.boolean(),
	updatedAt: z.string().min(1),
	note: z.string().optional()
});
const caseChecklistItemSchema = z.object({
	id: z.string().min(1),
	window: z.string().min(1),
	department: z.string().min(1),
	action: z.string().min(1),
	done: z.boolean(),
	updatedAt: z.string().optional()
});
const crisisPackOutputSchema = z.object({
	incidentSummary: z.string().min(1),
	severityJustification: z.string().min(1),
	holdingStatement: z.string().min(1),
	qna: z.array(z.object({
		question: z.string().min(1),
		answer: z.string().min(1)
	})),
	checklist: z.array(z.object({
		window: z.string().min(1),
		department: z.string().min(1),
		action: z.string().min(1),
		done: z.boolean().default(false)
	})),
	spokespersonNotes: z.object({
		say: z.array(z.string()),
		avoid: z.array(z.string())
	})
});
const socialCareReplyOutputSchema = z.object({
	sourceAssessment: z.object({
		tag: socialCareTagSchema,
		confidence: z.number().min(0).max(1),
		rationale: z.string().min(1),
		recommendedHandling: z.string().min(1)
	}),
	replies: z.array(z.object({
		style: socialCareReplyStyleSchema,
		label: z.string().min(1),
		text: z.string().min(1)
	}))
});
const opportunityBriefOutputSchema = z.object({
	facebookPostDraft: z.string().min(1),
	prAngles: z.array(z.object({
		headline: z.string().min(1),
		angle: z.string().min(1),
		targetOutletTier: z.string().min(1)
	})),
	videoBrief: z.object({
		title: z.string().min(1),
		durationSec: z.number().positive(),
		hook3s: z.string().min(1),
		scenes: z.array(z.object({
			beat: z.string().min(1),
			visual: z.string().min(1),
			voiceover: z.string().min(1)
		})),
		keyMessage: z.string().min(1),
		cta: z.string().min(1)
	})
});
const caseDraftSchema = z.discriminatedUnion("kind", [
	z.object({
		id: z.string().min(1),
		kind: z.literal("crisis_pack"),
		channel: socialCareChannelSchema.optional(),
		createdAt: z.string().min(1),
		model: z.string().optional(),
		data: crisisPackOutputSchema
	}),
	z.object({
		id: z.string().min(1),
		kind: z.literal("social_care_reply"),
		channel: socialCareChannelSchema.optional(),
		createdAt: z.string().min(1),
		model: z.string().optional(),
		data: socialCareReplyOutputSchema
	}),
	z.object({
		id: z.string().min(1),
		kind: z.literal("opportunity_brief"),
		channel: socialCareChannelSchema.optional(),
		createdAt: z.string().min(1),
		model: z.string().optional(),
		data: opportunityBriefOutputSchema
	}),
	z.object({
		id: z.string().min(1),
		kind: z.literal("checklist_action"),
		checklistItemId: z.string().min(1).optional(),
		channel: socialCareChannelSchema.optional(),
		createdAt: z.string().min(1),
		model: z.string().optional(),
		data: ChecklistActionOutputSchema
	}),
	z.object({
		id: z.string().min(1),
		kind: z.literal("spread_radar"),
		channel: socialCareChannelSchema.optional(),
		createdAt: z.string().min(1),
		model: z.string().optional(),
		data: SpreadRadarResultSchema
	})
]);
const caseStepSchema = z.enum([
	"triage",
	"issue",
	"press",
	"decision",
	"close"
]);
const brandRelevanceSchema = z.enum([
	"direct",
	"indirect",
	"none"
]);
const triageDecisionSchema = z.enum([
	"open",
	"watch",
	"dismiss"
]);
const caseTextBasisSchema = z.enum([
	"full_text",
	"titles",
	"mixed"
]);
const caseResponseOptionSchema = z.enum([
	"watch",
	"prepare",
	"respond"
]);
const caseTriageSchema = z.object({
	relevance: brandRelevanceSchema,
	reasons: z.array(z.string()),
	unknowns: z.array(z.string()),
	basis: caseTextBasisSchema,
	assessedAt: z.string().min(1),
	decision: triageDecisionSchema.optional(),
	dismissReason: z.string().optional(),
	decidedAt: z.string().optional(),
	decidedBy: z.string().optional()
});
const caseStatementSchema = z.object({
	id: z.string().min(1),
	text: z.string().min(1),
	sources: z.array(z.object({
		mentionId: z.string().min(1),
		quote: z.string()
	}))
});
const caseIssueSchema = z.object({
	statements: z.array(caseStatementSchema),
	unsupported: z.array(z.string()),
	unknowns: z.array(z.string()),
	basis: caseTextBasisSchema,
	generatedAt: z.string().min(1),
	model: z.string().optional(),
	confirmedAt: z.string().optional(),
	confirmedBy: z.string().optional(),
	verifier: z.string().optional(),
	verifierRequestedAt: z.string().optional()
});
const caseDecisionSchema = z.object({
	option: caseResponseOptionSchema,
	suggested: caseResponseOptionSchema,
	suggestedReason: z.string(),
	note: z.string().optional(),
	decidedAt: z.string().min(1),
	decidedBy: z.string().min(1),
	draftId: z.string().optional()
});
const caseTaskSchema = z.object({
	id: z.string().min(1),
	title: z.string().min(1),
	assignee: z.string().optional(),
	due: z.string().optional(),
	done: z.boolean(),
	createdAt: z.string().min(1),
	doneAt: z.string().optional()
});
const caseLogEntrySchema = z.object({
	id: z.string().min(1),
	at: z.string().min(1),
	actor: z.string(),
	kind: z.enum([
		"created",
		"triage",
		"issue",
		"press",
		"decision",
		"task",
		"alert",
		"close",
		"reopen"
	]),
	text: z.string()
});
const caseFlowSchema = z.object({
	step: caseStepSchema,
	triage: caseTriageSchema.optional(),
	issue: caseIssueSchema.optional(),
	rejectedMentionIds: z.array(z.string()).default([]),
	decision: caseDecisionSchema.optional(),
	tasks: z.array(caseTaskSchema).default([]),
	log: z.array(caseLogEntrySchema).default([]),
	closedAt: z.string().optional(),
	closedBy: z.string().optional(),
	closeReason: z.enum(["closed", "dismissed"]).optional(),
	closeSummary: z.string().optional()
});
const incidentCaseSchema = z.object({
	id: z.string().min(1),
	title: z.string().min(1),
	clusterId: z.string().optional(),
	mentionIds: z.array(z.string()),
	status: caseStatusSchema,
	severity: crisisLevelSchema,
	assignee: z.string().optional(),
	summary: z.string(),
	notes: z.string().optional(),
	checklist: z.array(caseChecklistItemSchema),
	drafts: z.array(caseDraftSchema),
	alertIds: z.array(z.string()),
	flow: caseFlowSchema.optional(),
	createdAt: z.string().min(1),
	updatedAt: z.string().min(1)
});
const pressDigestRecordSchema = z.object({
	id: z.string().min(1),
	title: z.string().min(1),
	dateFrom: z.string().min(1),
	dateTo: z.string().min(1),
	generatedAt: z.string().min(1),
	totalArticles: z.number().int().min(0),
	markdown: z.string(),
	html: z.string().optional(),
	reportMeta: z.record(z.string(), z.unknown())
});
const backupBundleSchema = z.object({
	version: z.literal(2),
	exportedAt: z.string().min(1),
	sourceBackend: z.enum(["gcp", "local"]),
	watchlists: z.array(watchlistRecordSchema),
	cases: z.array(incidentCaseSchema),
	overrides: z.array(labelOverrideSchema),
	mentions: z.array(mentionRecordSchema),
	digests: z.array(pressDigestRecordSchema)
});
const overviewQuerySchema = z.object({
	dateFrom: z.string().optional(),
	dateTo: z.string().optional(),
	channelType: z.union([channelTypeSchema, z.literal("all")]).optional(),
	sentiment: z.union([sentimentSchema, z.literal("all")]).optional(),
	minCrisisLevel: crisisLevelSchema.optional(),
	socialCareTag: z.union([socialCareTagSchema, z.literal("all")]).optional(),
	handledStatus: z.union([handledStatusSchema, z.literal("all")]).optional(),
	onlyRelevant: z.boolean().optional(),
	excludeOldRecycled: z.boolean().optional(),
	search: z.string().optional(),
	limit: z.number().int().min(1).max(500).optional()
});
const triageBatchItemResultSchema = z.object({
	id: z.string().min(1),
	isRelevant: z.boolean(),
	isOldRecycled: z.boolean(),
	sentiment: sentimentSchema,
	crisisLevel: crisisLevelSchema,
	topic: z.string().min(1),
	summary: z.string().min(1),
	socialCareTag: socialCareTagSchema.optional()
});
const aiActionRequestSchema = z.object({
	action: aiActionKindSchema,
	caseId: z.string().optional(),
	clusterId: z.string().optional(),
	mentionIds: z.array(z.string().min(1)).optional(),
	channel: socialCareChannelSchema.optional(),
	saveToCase: z.boolean().optional(),
	maxBatchSize: z.number().int().min(1).max(25).optional(),
	customContext: z.string().optional(),
	checklistItemId: z.string().min(1).optional(),
	kind: ChecklistActionKindSchema.optional()
});

//#endregion
//#region src/ai/action-engine.ts
const DEFAULT_TIMEOUT_MS = 45e3;
const DEFAULT_TRIAGE_BATCH_SIZE$1 = 20;
const MAX_TRIAGE_BATCH_SIZE$1 = 25;
var ActionEngineError = class extends Error {
	code;
	constructor(code, message, options) {
		super(message, options);
		this.name = "ActionEngineError";
		this.code = code;
	}
};
const llmChecklistActionPayloadSchema = z.object({
	title: z.string().min(1),
	summary: z.string().min(1),
	contentMarkdown: z.string().min(1),
	copyText: z.string().min(1),
	emailSubject: z.string().optional(),
	faqItems: z.array(z.object({
		question: z.string().min(1),
		answer: z.string().min(1)
	})).optional()
});
const caseIssueRawSchema = z.object({
	statements: z.array(z.object({
		text: z.string(),
		sources: z.array(z.object({
			n: z.number().int(),
			quote: z.string()
		})).default([])
	})),
	unknowns: z.array(z.string()).default([])
});
const triageBatchEnvelopeSchema = z.union([z.object({ items: z.array(triageBatchItemResultSchema) }), z.array(triageBatchItemResultSchema)]);
function tryParseJsonCandidate(candidate) {
	const trimmed = candidate.trim();
	if (!trimmed) return { ok: false };
	try {
		return {
			ok: true,
			value: JSON.parse(trimmed)
		};
	} catch {
		const repaired = trimmed.replace(/,\s*([}\]])/g, "$1");
		if (repaired !== trimmed) try {
			return {
				ok: true,
				value: JSON.parse(repaired)
			};
		} catch {
			return { ok: false };
		}
		return { ok: false };
	}
}
function findOutermostJsonSlice(text) {
	let start = -1;
	let openChar = null;
	let closeChar = null;
	for (let i = 0; i < text.length; i += 1) {
		const ch = text[i];
		if (ch === "{" || ch === "[") {
			start = i;
			openChar = ch;
			closeChar = ch === "{" ? "}" : "]";
			break;
		}
	}
	if (start === -1 || !openChar || !closeChar) return null;
	let depth = 0;
	let inString = false;
	let escaped = false;
	for (let i = start; i < text.length; i += 1) {
		const ch = text[i];
		if (inString) {
			if (escaped) escaped = false;
			else if (ch === "\\") escaped = true;
			else if (ch === "\"") inString = false;
			continue;
		}
		if (ch === "\"") {
			inString = true;
			continue;
		}
		if (ch === openChar) depth += 1;
		else if (ch === closeChar) {
			depth -= 1;
			if (depth === 0) return text.slice(start, i + 1);
		}
	}
	return null;
}
/**
* Defensively extract and parse a JSON object/array from raw LLM text.
* Strips markdown code fences, locates the outermost balanced JSON block,
* and tolerates trailing commas before throwing a localized ActionEngineError.
*/
function extractJsonFromText(raw) {
	const trimmed = raw.trim();
	if (!trimmed) throw new ActionEngineError("INVALID_JSON", "Mô hình AI trả về phản hồi rỗng, không chứa dữ liệu JSON hợp lệ.");
	const direct = tryParseJsonCandidate(trimmed);
	if (direct.ok) return direct.value;
	const fenceRegex = /```(?:json|JSON)?\s*([\s\S]*?)```/g;
	let match;
	while ((match = fenceRegex.exec(trimmed)) !== null) {
		const fenced = tryParseJsonCandidate(match[1] ?? "");
		if (fenced.ok) return fenced.value;
	}
	const outermost = findOutermostJsonSlice(trimmed);
	if (outermost) {
		const parsed = tryParseJsonCandidate(outermost);
		if (parsed.ok) return parsed.value;
	}
	throw new ActionEngineError("INVALID_JSON", "Phản hồi từ mô hình AI không đúng định dạng JSON hợp lệ. Vui lòng thử lại hoặc mở trong khung Chat.");
}
function formatZodIssues$1(error) {
	return error.issues.slice(0, 5).map((issue) => {
		return `${issue.path.length > 0 ? issue.path.join(".") : "root"}: ${issue.message}`;
	}).join("; ");
}
function truncateText(text, maxLen) {
	const clean = text.replace(/\s+/g, " ").trim();
	if (clean.length <= maxLen) return clean;
	return `${clean.slice(0, maxLen - 1)}…`;
}
function formatMentionContext(mentions, maxItems = 12) {
	if (mentions.length === 0) return "(Không có bài nguồn đính kèm; chỉ dựa trên tiêu đề và ngữ cảnh được cung cấp, tuyệt đối không bịa thêm số liệu.)";
	return mentions.slice(0, maxItems).map((m, idx) => {
		const excerpt = truncateText(m.content || m.mediaText || m.summary || "", 420);
		const parts = [
			`[${idx + 1}] ID=${m.id} | Kênh=${m.channelType} (${m.source}) | Nguồn=${m.publisher} (Tier ${m.publisherTier})`,
			`    Ngày đăng=${m.publishedDate}${m.dateUncertain ? " (chưa chắc chắn)" : ""} | Tương tác=${m.engagementTotal}${m.readCount !== null ? ` | Lượt đọc=${m.readCount}` : ""}`,
			`    Sắc thái=${m.sentiment ?? "chưa chấm"} | Cấp rủi ro=${m.crisisLevel} | Chủ đề=${m.topic ?? "chưa rõ"}`,
			`    Tiêu đề: ${m.title}`,
			`    URL: ${m.url}`
		];
		if (excerpt) parts.push(`    Trích đoạn: ${excerpt}`);
		return parts.join("\n");
	}).join("\n\n");
}
function getChannelToneGuide(channel) {
	switch (channel) {
		case "facebook": return "Facebook: gần gũi, minh bạch, câu văn mạch lạc vừa phải, khuyến khích nhắn tin Fanpage để hỗ trợ trực tiếp.";
		case "tiktok": return "TikTok: ngắn gọn, súc tích, thân thiện, nhịp điệu hiện đại, tránh văn phong hành chính dài dòng.";
		case "youtube": return "YouTube: lịch sự, có thông tin rõ ràng, tôn trọng người xem bình luận và mời liên hệ kênh hỗ trợ chính thức.";
		case "press": return "Báo chí (Press): trang trọng, chuẩn mực phát ngôn doanh nghiệp, chặt chẽ về pháp lý và dữ kiện đã kiểm chứng.";
	}
}
var ActionEngine = class {
	ctx;
	logger;
	defaultTimeoutMs;
	constructor(options) {
		this.ctx = options.ctx;
		this.logger = options.logger;
		this.defaultTimeoutMs = options.defaultTimeoutMs ?? DEFAULT_TIMEOUT_MS;
	}
	resolveLlmAndModel() {
		const llm = this.ctx.get("llm");
		if (!llm || typeof llm.stream !== "function") throw new ActionEngineError("LLM_UNAVAILABLE", "Dịch vụ mô hình AI hiện chưa khả dụng trên GenAI Platform. Vui lòng thử lại sau hoặc chuyển sang khung Chat.");
		const defaultModelSvc = this.ctx.get("agentDefaultModel");
		const selection = defaultModelSvc && typeof defaultModelSvc.currentSelection === "function" ? defaultModelSvc.currentSelection() : void 0;
		if (!selection || !selection.provider || !selection.model) throw new ActionEngineError("MODEL_UNAVAILABLE", "Chưa xác định được mô hình AI mặc định của nền tảng. Vui lòng kiểm tra cấu hình mô hình hoặc mở trong khung Chat.");
		return {
			llm,
			selection
		};
	}
	getCurrentModelLabel() {
		const defaultModelSvc = this.ctx.get("agentDefaultModel");
		const selection = defaultModelSvc && typeof defaultModelSvc.currentSelection === "function" ? defaultModelSvc.currentSelection() : void 0;
		if (!selection?.provider || !selection?.model) return void 0;
		return `${selection.provider}/${selection.model}`;
	}
	async invokeJsonLlm(params) {
		if (params.signal?.aborted) throw new ActionEngineError("LLM_ABORTED", "Yêu cầu phân tích AI đã bị hủy.");
		const { llm, selection } = this.resolveLlmAndModel();
		const timeoutController = new AbortController();
		const timer = setTimeout(() => {
			timeoutController.abort(/* @__PURE__ */ new Error("LLM request timeout"));
		}, this.defaultTimeoutMs);
		const combinedSignal = params.signal ? AbortSignal.any([params.signal, timeoutController.signal]) : timeoutController.signal;
		let fullText = "";
		try {
			for await (const chunk of llm.stream({
				provider: selection.provider,
				model: selection.model,
				reasoningEffort: selection.reasoningEffort,
				system: `${params.system}\n${AI_DATE_INSTRUCTION}`,
				messages: [{
					role: "user",
					content: [{
						type: "text",
						text: formatIsoDatesInText(params.prompt)
					}]
				}],
				temperature: params.temperature ?? .25,
				maxTokens: params.maxTokens ?? 3072,
				signal: combinedSignal
			})) {
				if (combinedSignal.aborted) {
					if (timeoutController.signal.aborted && !params.signal?.aborted) throw new ActionEngineError("LLM_TIMEOUT", `Yêu cầu gọi mô hình AI quá thời gian chờ (${Math.round(this.defaultTimeoutMs / 1e3)} giây). Vui lòng thử lại hoặc mở trong khung Chat.`);
					throw new ActionEngineError("LLM_ABORTED", "Yêu cầu phân tích AI đã bị hủy giữa chừng.");
				}
				if (chunk.type === "text-delta" && typeof chunk.text === "string") fullText += chunk.text;
				else if (chunk.type === "finish" && chunk.reason) {
					if (chunk.reason.kind === "aborted") {
						if (timeoutController.signal.aborted && !params.signal?.aborted) throw new ActionEngineError("LLM_TIMEOUT", `Yêu cầu gọi mô hình AI quá thời gian chờ (${Math.round(this.defaultTimeoutMs / 1e3)} giây). Vui lòng thử lại.`);
						throw new ActionEngineError("LLM_ABORTED", "Yêu cầu phân tích AI đã bị hủy giữa chừng.");
					}
					if (chunk.reason.kind === "error") throw new ActionEngineError("LLM_ERROR", `Mô hình AI trả về lỗi: ${chunk.reason.failure?.message || "Lỗi không xác định từ mô hình"}. Vui lòng thử lại hoặc chuyển sang khung Chat.`);
				}
			}
		} catch (error) {
			if (error instanceof ActionEngineError) throw error;
			if (timeoutController.signal.aborted && !params.signal?.aborted) throw new ActionEngineError("LLM_TIMEOUT", `Yêu cầu gọi mô hình AI quá thời gian chờ (${Math.round(this.defaultTimeoutMs / 1e3)} giây). Vui lòng thử lại hoặc mở trong khung Chat.`, { cause: error });
			if (params.signal?.aborted || error instanceof Error && error.name === "AbortError") throw new ActionEngineError("LLM_ABORTED", "Yêu cầu phân tích AI đã bị hủy giữa chừng.", { cause: error });
			const message = error instanceof Error ? error.message : String(error);
			this.logger?.warn?.("ActionEngine LLM call failed:", message);
			throw new ActionEngineError("LLM_ERROR", `Không thể kết nối mô hình AI: ${message}. Vui lòng thử lại hoặc chuyển sang khung Chat.`, { cause: error });
		} finally {
			clearTimeout(timer);
		}
		const parsed = extractJsonFromText(fullText);
		const validated = params.schema.safeParse(parsed);
		if (!validated.success) throw new ActionEngineError("SCHEMA_VALIDATION_FAILED", `Dữ liệu AI trả về chưa khớp cấu trúc yêu cầu (${formatZodIssues$1(validated.error)}). Vui lòng thử lại.`);
		return formatIsoDatesDeep(validated.data);
	}
	/**
	* Branch A: Generate a 5-part crisis response kit (summary, holding statement,
	* 5 Q&A items, 0–24h cross-department checklist, and spokesperson say/avoid notes).
	*/
	async generateCrisisPack(input) {
		const system = [
			"Bạn là Giám đốc Truyền thông Khủng hoảng (Marcom) chuyên trách địa bàn Phú Quốc & sự kiện APEC.",
			"Yêu cầu bắt buộc:",
			"- Viết bằng tiếng Việt chuẩn mực, chuyên nghiệp, bình tĩnh, minh bạch và trung thực tuyệt đối với dữ kiện nguồn.",
			"- KHÔNG bịa đặt số liệu, tên nhân vật, văn bản pháp lý hay mốc thời gian không có trong bài nguồn.",
			"- Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ (không thêm lời giải thích ngoài JSON).",
			"Cấu trúc JSON bắt buộc:",
			"{",
			"  \"incidentSummary\": \"Tóm tắt bản chất sự vụ (3-5 câu, nêu rõ diễn biến, kênh lan truyền và rủi ro chính)\",",
			"  \"severityJustification\": \"Cơ sở đánh giá mức độ nghiêm trọng dựa trên hạng nguồn, mức lan truyền và tác động\",",
			"  \"holdingStatement\": \"Thông cáo tạm thời (Holding Statement) sẵn sàng trình duyệt, thể hiện thái độ cầu thị, trách nhiệm và đang phối hợp xác minh\",",
			"  \"qna\": [ /* ĐÚNG 5 cặp { \"question\": \"...\", \"answer\": \"...\" } cho báo chí & công chúng */ ],",
			"  \"checklist\": [ /* Checklist hành động 0-24 giờ, phân rõ các phòng ban: \"Vận hành\", \"Truyền thông PR\", \"CSKH / Social Care\", \"Pháp chế\", \"Ban Lãnh đạo\", mỗi mục có { \"window\": \"0-1 giờ\" | \"1-4 giờ\" | \"4-12 giờ\" | \"12-24 giờ\", \"department\": \"...\", \"action\": \"...\", \"done\": false } */ ],",
			"  \"spokespersonNotes\": { \"say\": [\"...\"], \"avoid\": [\"...\"] }",
			"}"
		].join("\n");
		const prompt = [
			`Tiêu đề sự vụ: ${input.incidentTitle.trim() || "Sự vụ truyền thông cần xử lý"}`,
			input.caseContext?.trim() ? `Ngữ cảnh bổ sung từ đội Marcom:\n${input.caseContext.trim()}` : "",
			`Danh sách bài nguồn liên quan (${input.mentions.length} bài):`,
			formatMentionContext(input.mentions),
			"Hãy soạn đầy đủ Bộ tài liệu ứng phó khủng hoảng 5 phần dưới dạng JSON."
		].filter(Boolean).join("\n\n");
		return this.invokeJsonLlm({
			system,
			prompt,
			schema: crisisPackOutputSchema,
			temperature: .25,
			maxTokens: 3500,
			signal: input.signal
		});
	}
	/**
	* Branch B: Assess source authenticity (real_customer / seeding_suspect / rumor / normal)
	* and draft 3 channel-appropriate Social Care replies.
	*/
	async generateSocialCareReply(input) {
		const system = [
			"Bạn là Chuyên gia Social Care & Quản trị Cộng đồng của khối Marcom (chủ đề Phú Quốc & APEC).",
			"Yêu cầu bắt buộc:",
			"- Đánh giá khách quan nguồn bài viết/bình luận thành 1 trong 4 nhãn: \"real_customer\", \"seeding_suspect\", \"rumor\", \"normal\".",
			"- Nếu có dấu hiệu \"seeding_suspect\" hoặc \"rumor\", khuyến nghị rõ hướng kiểm chứng dữ kiện nội bộ và báo cáo nền tảng thay vì tranh cãi công khai.",
			"- Soạn ĐÚNG 3 phương án phản hồi với 3 mã style bắt buộc: \"public_concise\" (Ngắn gọn công khai), \"empathetic_inbox\" (Mềm mỏng hỗ trợ inbox), \"neutral_fact\" (Trung lập dẫn sự thật).",
			`- Điều chỉnh giọng điệu phù hợp kênh ${input.channel}: ${getChannelToneGuide(input.channel)}`,
			"- Trung thực dữ kiện, không bịa chính sách bồi thường hay số liệu ngoài nguồn.",
			"- Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ.",
			"Cấu trúc JSON bắt buộc:",
			"{",
			"  \"sourceAssessment\": {",
			"    \"tag\": \"real_customer\" | \"seeding_suspect\" | \"rumor\" | \"normal\",",
			"    \"confidence\": 0.0-1.0,",
			"    \"rationale\": \"Lý do nhận diện ngắn gọn, cụ thể\",",
			"    \"recommendedHandling\": \"Khuyến nghị hướng xử lý cho đội Social Care\"",
			"  },",
			"  \"replies\": [",
			"    { \"style\": \"public_concise\", \"label\": \"Ngắn gọn công khai\", \"text\": \"...\" },",
			"    { \"style\": \"empathetic_inbox\", \"label\": \"Mềm mỏng hỗ trợ inbox\", \"text\": \"...\" },",
			"    { \"style\": \"neutral_fact\", \"label\": \"Trung lập dẫn sự thật\", \"text\": \"...\" }",
			"  ]",
			"}"
		].join("\n");
		const prompt = [
			`Kênh phản hồi mục tiêu: ${input.channel}`,
			input.brandTone?.trim() ? `Định hướng giọng thương hiệu bổ sung: ${input.brandTone.trim()}` : "",
			"Nội dung bài viết / phản ánh cần xử lý:",
			formatMentionContext([input.mention], 1),
			"Hãy phân loại nguồn và soạn đủ 3 phương án phản hồi dưới dạng JSON."
		].filter(Boolean).join("\n\n");
		return this.invokeJsonLlm({
			system,
			prompt,
			schema: socialCareReplyOutputSchema,
			temperature: .3,
			maxTokens: 2048,
			signal: input.signal
		});
	}
	/**
	* Branch C: Turn positive or viral coverage into a Facebook draft, 2 PR angles,
	* and a short-form video brief anchored to Phú Quốc & APEC.
	*/
	async generateOpportunityBrief(input) {
		const system = [
			"Bạn là Giám đốc Nội dung & Truyền thông Thương hiệu (Marcom) phụ trách chiến dịch Phú Quốc & APEC.",
			"Yêu cầu bắt buộc:",
			"- Khai thác các tin bài tích cực / lan truyền tốt thành gói cơ hội truyền thông thực thi được ngay.",
			"- Bám sát sự kiện và chi tiết thực tế trong bài nguồn; TUYỆT ĐỐI không bịa số liệu thống kê, giải thưởng hay phát ngôn ngoài nguồn.",
			"- Gồm đủ: 1 bản nháp bài đăng Facebook nối sóng, ĐÚNG 2 góc khai thác bài PR mở rộng kèm hạng đầu báo mục tiêu (ví dụ: Tier 1 - Báo chính thống toàn quốc, Tier 2 - Báo kinh tế/du lịch), và 1 Brief kịch bản Video ngắn (hook 3 giây đầu, dàn ý cảnh quay, thông điệp chính và CTA gắn với Phú Quốc & APEC).",
			"- Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ.",
			"Cấu trúc JSON bắt buộc:",
			"{",
			"  \"facebookPostDraft\": \"Nội dung bài đăng Facebook nối sóng có cấu trúc thu hút và hashtag phù hợp\",",
			"  \"prAngles\": [",
			"    { \"headline\": \"...\", \"angle\": \"...\", \"targetOutletTier\": \"...\" },",
			"    { \"headline\": \"...\", \"angle\": \"...\", \"targetOutletTier\": \"...\" }",
			"  ],",
			"  \"videoBrief\": {",
			"    \"title\": \"...\",",
			"    \"durationSec\": 45,",
			"    \"hook3s\": \"Câu/hình mở màn 3 giây đầu giữ chân người xem\",",
			"    \"scenes\": [ { \"beat\": \"0-3s\", \"visual\": \"...\", \"voiceover\": \"...\" } ],",
			"    \"keyMessage\": \"...\",",
			"    \"cta\": \"Lời kêu gọi hành động gắn với Phú Quốc & APEC\"",
			"  }",
			"}"
		].join("\n");
		const prompt = [
			`Chủ đề / Cụm tin tích cực: ${input.title.trim() || "Cơ hội truyền thông Phú Quốc & APEC"}`,
			input.focusTopic?.trim() ? `Trọng tâm khai thác bổ sung: ${input.focusTopic.trim()}` : "",
			`Các bài nguồn tham chiếu (${input.mentions.length} bài):`,
			formatMentionContext(input.mentions),
			"Hãy tạo gói Cơ hội truyền thông & Brief Video ngắn dưới dạng JSON."
		].filter(Boolean).join("\n\n");
		return this.invokeJsonLlm({
			system,
			prompt,
			schema: opportunityBriefOutputSchema,
			temperature: .4,
			maxTokens: 2800,
			signal: input.signal
		});
	}
	/**
	* Semantic batch triage (up to 25 mentions/call, default 20) using the Phú Quốc & APEC rubric.
	* Strictly skips any mention already marked `userOverridden === true`.
	*/
	async triageBatch(input) {
		const overriddenIds = /* @__PURE__ */ new Set();
		if (input.existingOverrides) {
			if (Array.isArray(input.existingOverrides)) {
				for (const ov of input.existingOverrides) if (ov.userOverridden) overriddenIds.add(ov.mentionId);
			} else for (const [id, ov] of input.existingOverrides.entries()) if (ov.userOverridden) overriddenIds.add(id);
		}
		let skippedUserOverridden = 0;
		const eligible = [];
		for (const mention of input.mentions) {
			if ("userOverridden" in mention && mention.userOverridden === true || overriddenIds.has(mention.id)) {
				skippedUserOverridden += 1;
				continue;
			}
			eligible.push(mention);
		}
		const cap = Math.max(1, Math.min(input.maxBatchSize ?? DEFAULT_TRIAGE_BATCH_SIZE$1, MAX_TRIAGE_BATCH_SIZE$1));
		const batch = eligible.slice(0, cap);
		if (batch.length === 0) return {
			analyzed: 0,
			skippedUserOverridden,
			items: []
		};
		const batchIdSet = new Set(batch.map((m) => m.id));
		const system = [
			"Bạn là Chuyên viên Lắng nghe Mạng xã hội & Đánh giá Khủng hoảng Truyền thông cho chủ đề Phú Quốc & APEC.",
			"Chấm điểm ngữ nghĩa từng bài theo bộ tiêu chí chuẩn:",
			"1. isRelevant: true nếu bài nói trực tiếp về hạ tầng/quy hoạch/APEC 2027 tại Phú Quốc, chất lượng dịch vụ/du lịch/môi trường/giá cả/giao thông/chính sách tại Phú Quốc hoặc thương hiệu/dự án trọng điểm tại Phú Quốc; false nếu là tin rao vặt, quảng cáo vé/combo tour đại trà, tuyển dụng, hoặc chỉ nhắc lướt tên Phú Quốc.",
			"2. isOldRecycled: true nếu là tin cũ đào lại sự vụ đã khép lại mà không có diễn biến mới.",
			"3. sentiment: \"positive\" | \"neutral\" | \"negative\".",
			"4. crisisLevel: 0 (Bình thường), 1 (Cần lưu ý - phản ánh nhỏ lẻ), 2 (Cảnh báo sớm - báo Tier 1-2 hoặc MXH lan nhanh/chủ đề nhạy cảm APEC, an toàn du khách), 3 (Khủng hoảng khẩn cấp - nhiều kênh đồng loạt tiêu cực, đột biến lớn).",
			"5. topic: ưu tiên dùng 1 trong các nhãn ngắn gọn: \"hạ tầng APEC\", \"du lịch dịch vụ\", \"quy hoạch dự án\", \"chính sách\", \"môi trường\", \"thương hiệu\", \"an ninh trật tự\", \"khác\".",
			"6. socialCareTag: \"normal\" | \"real_customer\" | \"seeding_suspect\" | \"rumor\".",
			"7. summary: tóm tắt trung thực 1-2 câu bằng tiếng Việt, không bịa số liệu.",
			"Chỉ trả về DUY NHẤT JSON dạng { \"items\": [ { \"id\", \"isRelevant\", \"isOldRecycled\", \"sentiment\", \"crisisLevel\", \"topic\", \"summary\", \"socialCareTag\" } ] } cho đúng các ID được cung cấp."
		].join("\n");
		const prompt = [
			input.watchlistContext?.trim() ? `Ngữ cảnh watchlist đang theo dõi:\n${input.watchlistContext.trim()}` : "",
			`Hãy chấm điểm ${batch.length} bài viết sau (giữ nguyên chính xác trường id):`,
			formatMentionContext(batch, cap)
		].filter(Boolean).join("\n\n");
		const rawParsed = await this.invokeJsonLlm({
			system,
			prompt,
			schema: triageBatchEnvelopeSchema,
			temperature: .1,
			maxTokens: 4608,
			signal: input.signal
		});
		const candidateItems = Array.isArray(rawParsed) ? rawParsed : rawParsed.items;
		const seen = /* @__PURE__ */ new Set();
		const items = [];
		for (const item of candidateItems) {
			if (!batchIdSet.has(item.id)) continue;
			if (overriddenIds.has(item.id)) continue;
			if (seen.has(item.id)) continue;
			seen.add(item.id);
			items.push({
				id: item.id,
				isRelevant: item.isRelevant,
				isOldRecycled: item.isOldRecycled,
				sentiment: item.sentiment,
				crisisLevel: item.crisisLevel,
				topic: item.topic.trim() || "khác",
				summary: item.summary.trim(),
				...item.socialCareTag ? { socialCareTag: item.socialCareTag } : {}
			});
		}
		return {
			analyzed: items.length,
			skippedUserOverridden,
			items
		};
	}
	buildChecklistFallback(input, generatedAt, reason) {
		const { incidentCase, checklistItem, kind, linkedMentions, holdingStatement } = input;
		const severityLabel = incidentCase.severity === 3 ? "Cấp 3 — Khẩn cấp" : incidentCase.severity === 2 ? "Cấp 2 — Cảnh báo sớm" : incidentCase.severity === 1 ? "Cấp 1 — Lưu ý" : "Cấp 0 — Bình thường";
		const doneTasks = incidentCase.checklist.filter((c) => c.done);
		const doneSummary = doneTasks.length > 0 ? doneTasks.map((c) => `${c.department}: ${c.action}`).join("; ") : "Đang triển khai các hạng mục xác minh ban đầu";
		const sourceLines = linkedMentions.length > 0 ? linkedMentions.slice(0, 5).map((m, i) => `${i + 1}. [${m.publisher} · ${m.publishedDate}] ${m.title} (${m.url})`).join("\n") : "- Chưa có bài nguồn đính kèm (căn cứ trên mô tả Hồ sơ sự vụ).";
		const fallbackNote = reason ? `\n\n> Lưu ý: Bản nháp chuẩn hóa được khởi tạo tự động do dịch vụ AI tạm gián đoạn (${reason}). Vui lòng rà soát trước khi sử dụng.` : "";
		if (kind === "exec_brief") {
			const copyText$1 = [
				`[TIN NHANH 30S · ${severityLabel.toUpperCase()}] ${incidentCase.title}`,
				`• Vụ việc: ${incidentCase.summary || incidentCase.title}`,
				`• Ảnh hưởng thương hiệu/điểm đến: Ghi nhận ${linkedMentions.length} bài nguồn liên quan; cần theo dõi sát phản ứng dư luận tại Phú Quốc & APEC.`,
				`• Mức rủi ro: ${severityLabel} (Trạng thái hiện tại: ${incidentCase.status}).`,
				`• Đã xử lý: ${doneSummary}.`,
				`• Đề xuất xin duyệt: Phê duyệt hạng mục "${checklistItem.action}" (${checklistItem.window}) và thống nhất thông điệp phát ngôn.`
			].join("\n");
			return ChecklistActionOutputSchema.parse({
				kind,
				checklistItemId: checklistItem.id,
				dept: checklistItem.department,
				title: `Tin nhanh 30s trình Ban Lãnh đạo: ${incidentCase.title}`,
				summary: "Bản tóm tắt 5 gạch đầu dòng sẵn sàng gửi Zalo/Lark/Telegram cho Ban Lãnh đạo.",
				contentMarkdown: `${copyText$1}${fallbackNote}`,
				copyText: copyText$1,
				generatedAt
			});
		}
		if (kind === "verify_email") {
			const emailSubject = `[KHẨN · ${checklistItem.window}] Đề nghị ${checklistItem.department} xác minh sự vụ: ${incidentCase.title}`;
			const copyText$1 = [
				`Kính gửi Anh/Chị phụ trách ${checklistItem.department},`,
				"",
				`Đội Truyền thông (Marcom) vừa ghi nhận sự vụ cần phối hợp xác minh gấp trong khung ${checklistItem.window}:`,
				`- Sự vụ: ${incidentCase.title} (${severityLabel})`,
				`- Tóm tắt: ${incidentCase.summary || incidentCase.title}`,
				`- Hạng mục đề nghị phối hợp: ${checklistItem.action}`,
				"",
				"Nguồn bài viết ghi nhận:",
				sourceLines,
				"",
				"Đề nghị Quý bộ phận xác minh và phản hồi các điểm sau:",
				"1. Tính xác thực của thông tin nêu trong bài phản ánh so với hồ sơ/biên bản thực tế.",
				"2. Nguyên nhân, mốc thời gian và các đơn vị liên quan đang xử lý.",
				"3. Phương án khắc phục và thông tin được phép công bố ra bên ngoài.",
				"",
				`Rất mong nhận được phản hồi trong khung thời gian ${checklistItem.window} để kịp thời tổng hợp trình Ban Lãnh đạo.`,
				"Trân trọng,\nĐội Marcom"
			].join("\n");
			return ChecklistActionOutputSchema.parse({
				kind,
				checklistItemId: checklistItem.id,
				dept: checklistItem.department,
				title: `Email xác minh nội bộ gửi ${checklistItem.department}`,
				summary: `Mẫu email phối hợp xác minh gửi ${checklistItem.department} (SLA ${checklistItem.window}).`,
				emailSubject,
				contentMarkdown: `**Tiêu đề Email:** ${emailSubject}\n\n${copyText$1}${fallbackNote}`,
				copyText: `Tiêu đề: ${emailSubject}\n\n${copyText$1}`,
				generatedAt
			});
		}
		if (kind === "cskh_faq") {
			const faqItems = [
				{
					question: "Đơn vị đã nắm được thông tin về sự việc này chưa?",
					answer: holdingStatement?.trim() || "Chúng tôi đã tiếp nhận thông tin phản ánh và đang phối hợp chặt chẽ với các bộ phận liên quan để kiểm tra, xử lý minh bạch."
				},
				{
					question: "Hiện tại dịch vụ / hoạt động tại điểm đến có bị ảnh hưởng không?",
					answer: "Các bộ phận vận hành đang kiểm tra thực tế và duy trì hỗ trợ du khách liên tục; mọi cập nhật chính thức sẽ được thông báo sớm nhất."
				},
				{
					question: "Khách hàng cần hỗ trợ trực tiếp hoặc phản ánh thêm thì liên hệ qua đâu?",
					answer: "Quý khách vui lòng nhắn tin trực tiếp qua Fanpage chính thức hoặc gọi Tổng đài CSKH để nhân viên tiếp nhận và xử lý kịp thời."
				},
				{
					question: "Khi nào đơn vị có thông tin phản hồi chính thức?",
					answer: `Đội ngũ phụ trách đang khẩn trương xác minh trong khung ${checklistItem.window} và sẽ cập nhật ngay khi có kết quả chính xác.`
				},
				{
					question: "Thông tin lan truyền trên mạng xã hội có chính xác hoàn toàn không?",
					answer: "Chúng tôi đang đối chiếu dữ kiện thực tế cùng các bên liên quan và kính mong Quý khách theo dõi thông báo từ kênh chính thức của đơn vị."
				}
			];
			const copyText$1 = faqItems.map((f, idx) => `Q${idx + 1}: ${f.question}\nA${idx + 1}: ${f.answer}`).join("\n\n");
			return ChecklistActionOutputSchema.parse({
				kind,
				checklistItemId: checklistItem.id,
				dept: checklistItem.department,
				title: `Bộ FAQ tổng đài & Social Care (${faqItems.length} câu hỏi)`,
				summary: "Bộ câu hỏi – trả lời nhanh cho đội CSKH / Fanpage, thống nhất với Holding Statement.",
				contentMarkdown: `${copyText$1}${fallbackNote}`,
				copyText: copyText$1,
				faqItems,
				generatedAt
			});
		}
		const copyText = [
			`Hạng mục thực thi (${checklistItem.window} · ${checklistItem.department}): ${checklistItem.action}`,
			`Sự vụ: ${incidentCase.title} (${severityLabel})`,
			"",
			"Các bước đề xuất thực hiện ngay:",
			`1. Rà soát thông tin nguồn (${linkedMentions.length} bài liên kết) và đối chiếu thực tế thuộc phạm vi ${checklistItem.department}.`,
			`2. Hoàn thành đầu việc "${checklistItem.action}" trong khung ${checklistItem.window}.`,
			"3. Báo cáo kết quả lên Hồ sơ sự vụ trên GenAI Platform để đồng bộ với các bộ phận khác."
		].join("\n");
		return ChecklistActionOutputSchema.parse({
			kind,
			checklistItemId: checklistItem.id,
			dept: checklistItem.department,
			title: `Bản nháp thực thi: ${checklistItem.department}`,
			summary: `Đề xuất triển khai cho hạng mục "${checklistItem.action}".`,
			contentMarkdown: `${copyText}${fallbackNote}`,
			copyText,
			generatedAt
		});
	}
	/**
	* Case step 2: numbered statements of what happened, each citing numbered articles with a verbatim
	* quote, plus what the articles leave unclear. The caller checks every quote against the stored
	* article before showing a statement as fact.
	*/
	async generateCaseIssue(input) {
		const system = [
			"Bạn là biên tập viên theo dõi báo chí của khối Marcom, tóm tắt sự việc chỉ từ các bài báo được cung cấp.",
			"Yêu cầu bắt buộc:",
			"- Mỗi ý trong \"statements\" là MỘT dữ kiện cụ thể mà ít nhất một bài nêu rõ. Không suy đoán, không thêm bối cảnh ngoài bài, không gán sự việc cho thương hiệu nếu bài không nhắc.",
			"- Mỗi ý phải có \"sources\": số thứ tự bài [n] và \"quote\" là đoạn SAO CHÉP NGUYÊN VĂN (tối thiểu 8 ký tự, tối đa 200 ký tự) từ chính bài đó, chứng minh ý.",
			"- Bài chỉ có tiêu đề thì quote phải là một đoạn nguyên văn của tiêu đề.",
			"- Điều bài không nói rõ (đơn vị liên quan, nguyên nhân, con số mâu thuẫn giữa các báo) ghi vào \"unknowns\", mỗi mục một câu hỏi ngắn.",
			"- Tiếng Việt, ngắn gọn, tối đa 8 ý. Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ.",
			"Cấu trúc JSON bắt buộc:",
			"{ \"statements\": [ { \"text\": \"...\", \"sources\": [ { \"n\": 1, \"quote\": \"...\" } ] } ], \"unknowns\": [\"...\"] }"
		].join("\n");
		const blocks = input.articles.slice(0, 15).map((a, idx) => {
			const body = a.text ? truncateText(a.text, 3200) : "(chỉ có tiêu đề, chưa đọc toàn văn)";
			return `[${idx + 1}] ${a.publisher} · ${a.publishedAt}\nTiêu đề: ${a.title}\nNội dung: ${body}`;
		});
		const prompt = [
			`Hồ sơ sự vụ: ${input.incidentTitle.trim()}`,
			`Các bài báo (${blocks.length} bài):`,
			blocks.join("\n\n"),
			"Hãy tạo bản tóm tắt có nguồn đúng cấu trúc JSON."
		].join("\n\n");
		return this.invokeJsonLlm({
			system,
			prompt,
			schema: caseIssueRawSchema,
			temperature: .1,
			maxTokens: 3e3,
			signal: input.signal
		});
	}
	/**
	* Proactive Branch A Executable Checklist generator:
	* produces role-matched drafts (`exec_brief`, `verify_email`, `cskh_faq`, `generic_task`)
	* with graceful deterministic fallback if the LLM service is unavailable or times out.
	*/
	async generateChecklistAction(input) {
		const generatedAt = toVietnamIso(/* @__PURE__ */ new Date()).iso;
		if (input.kind === "create_watchlist") return formatIsoDatesDeep(this.buildChecklistFallback(input, generatedAt));
		const system = [
			"Bạn là Trợ lý Điều phối Khủng hoảng Truyền thông (Marcom) trên GenAI Platform (chủ đề Phú Quốc & APEC).",
			"Yêu cầu bắt buộc:",
			"- Viết bằng tiếng Việt chuyên nghiệp, trung thực tuyệt đối với dữ kiện nguồn; KHÔNG bịa số liệu, tên cá nhân hay văn bản pháp lý.",
			"- Chỉ trả về DUY NHẤT một đối tượng JSON hợp lệ.",
			{
				exec_brief: [
					"Chế độ: TIN NHANH 30 GIÂY TRÌNH BAN LÃNH ĐẠO (exec_brief).",
					"- Viết ĐÚNG 5 gạch đầu dòng súc tích, đọc trong 30 giây:",
					"  1. Vụ việc gì",
					"  2. Mức ảnh hưởng tới thương hiệu/điểm đến Phú Quốc & APEC",
					"  3. Mức rủi ro hiện tại",
					"  4. Đã xử lý gì",
					"  5. Đề xuất xin duyệt gì",
					"- Trường `copyText` trình bày sạch, ngắn gọn, sẵn sàng dán gửi Zalo/Lark/Telegram."
				].join("\n"),
				verify_email: [
					`Chế độ: EMAIL XÁC MINH NỘI BỘ gửi phòng ban "${input.checklistItem.department}" (verify_email).`,
					"- Trả về `emailSubject` rõ ràng, mang tính khẩn cấp phù hợp khung SLA.",
					"- Nội dung email xưng hô chuyên nghiệp, trích dẫn các bài nguồn liên quan, nêu rõ 3–4 câu hỏi xác minh cụ thể cần phòng ban trả lời và mốc SLA.",
					"- Trường `copyText` bao gồm cả tiêu đề và nội dung email sẵn sàng dán vào trình gửi thư (không tự động gửi)."
				].join("\n"),
				cskh_faq: [
					"Chế độ: BỘ FAQ TỔNG ĐÀI & SOCIAL CARE (cskh_faq).",
					"- Trả về `faqItems` gồm 5 đến 7 cặp `{ \"question\": \"...\", \"answer\": \"...\" }` ngắn gọn, lịch sự, nhất quán hoàn toàn với Holding Statement (nếu có).",
					"- Trường `copyText` trình bày toàn bộ Q1..Qn để nhân viên tổng đài / Fanpage sao chép nhanh."
				].join("\n"),
				generic_task: [
					`Chế độ: BẢN NHÁP THỰC THI HẠNG MỤC cho phòng ban "${input.checklistItem.department}" (generic_task).`,
					"- Tạo bản nháp hành động cụ thể, có cấu trúc rõ ràng, bám sát đầu việc checklist và dữ kiện nguồn.",
					"- Trường `copyText` sẵn sàng sao chép gửi nội bộ."
				].join("\n")
			}[input.kind],
			"Cấu trúc JSON bắt buộc:",
			"{",
			"  \"title\": \"Tiêu đề ngắn gọn của sản phẩm đầu ra\",",
			"  \"summary\": \"Tóm tắt 1 câu về mục đích sử dụng\",",
			"  \"contentMarkdown\": \"Nội dung trình bày Markdown rõ ràng\",",
			"  \"copyText\": \"Văn bản thuần sẵn sàng sao chép gửi Zalo/Email/Tổng đài\",",
			"  \"emailSubject\": \"(Bắt buộc nếu verify_email) Tiêu đề email xác minh\",",
			"  \"faqItems\": [ /* (Bắt buộc nếu cskh_faq) 5-7 cặp { \"question\": \"...\", \"answer\": \"...\" } */ ]",
			"}"
		].join("\n");
		const doneItems = input.incidentCase.checklist.filter((c) => c.done).map((c) => `- [x] (${c.window} · ${c.department}) ${c.action}`).join("\n");
		const prompt = [
			`Hồ sơ sự vụ: ${input.incidentCase.title} (Cấp ${input.incidentCase.severity}, trạng thái: ${input.incidentCase.status})`,
			`Tóm tắt sự vụ: ${input.incidentCase.summary || input.incidentCase.title}`,
			`Hạng mục checklist đang thực thi: [${input.checklistItem.window} · ${input.checklistItem.department}] ${input.checklistItem.action}`,
			doneItems ? `Các hạng mục đã hoàn thành:\n${doneItems}` : "",
			input.holdingStatement?.trim() ? `Holding Statement hiện có của Hồ sơ:\n${input.holdingStatement.trim()}` : "",
			`Các bài nguồn liên kết (${input.linkedMentions.length} bài):`,
			formatMentionContext(input.linkedMentions, 8),
			"Hãy tạo sản phẩm đầu ra đúng cấu trúc JSON yêu cầu."
		].filter(Boolean).join("\n\n");
		try {
			const llmData = await this.invokeJsonLlm({
				system,
				prompt,
				schema: llmChecklistActionPayloadSchema,
				temperature: .25,
				maxTokens: 2400,
				signal: input.signal
			});
			return ChecklistActionOutputSchema.parse({
				kind: input.kind,
				checklistItemId: input.checklistItem.id,
				dept: input.checklistItem.department,
				title: llmData.title.trim(),
				summary: llmData.summary.trim(),
				contentMarkdown: llmData.contentMarkdown.trim(),
				copyText: llmData.copyText.trim(),
				...llmData.emailSubject?.trim() ? { emailSubject: llmData.emailSubject.trim() } : {},
				...llmData.faqItems && llmData.faqItems.length > 0 ? { faqItems: llmData.faqItems } : {},
				generatedAt
			});
		} catch (error) {
			if (input.signal?.aborted) throw error;
			const msg = error instanceof Error ? error.message : String(error);
			this.logger?.warn?.("generateChecklistAction fallback triggered:", msg);
			return formatIsoDatesDeep(this.buildChecklistFallback(input, generatedAt, msg));
		}
	}
};

//#endregion
//#region src/ai/spread-radar.ts
const LIVE_RSS_TIMEOUT_MS = 6e3;
const REPO_LOOKBACK_DAYS = 30;
const MULTIWORD_ANCHORS = [
	{
		norm: "phú quốc",
		display: "Phú Quốc"
	},
	{
		norm: "apec 2027",
		display: "APEC 2027"
	},
	{
		norm: "sun group",
		display: "Sun Group"
	},
	{
		norm: "sun world",
		display: "Sun World"
	},
	{
		norm: "kiên giang",
		display: "Kiên Giang"
	},
	{
		norm: "an giang",
		display: "An Giang"
	},
	{
		norm: "việt nam",
		display: "Việt Nam"
	},
	{
		norm: "đảo ngọc",
		display: "Đảo Ngọc"
	},
	{
		norm: "du lịch",
		display: "Du lịch"
	}
];
const SINGLEWORD_ANCHORS = new Map([
	["apec", "APEC"],
	["sungroup", "Sun Group"],
	["vietnam", "Việt Nam"]
]);
const ANCHOR_SUBWORDS = new Set([
	"phú",
	"quốc",
	"kiên",
	"giang",
	"an",
	"việt",
	"nam",
	"sun",
	"group",
	"world",
	"apec",
	"đảo",
	"ngọc",
	"du",
	"lịch"
]);
const VIETNAMESE_STOPWORDS = new Set([
	"và",
	"của",
	"cho",
	"với",
	"tại",
	"các",
	"những",
	"một",
	"hai",
	"ba",
	"bốn",
	"sáu",
	"bảy",
	"tám",
	"chín",
	"mười",
	"trăm",
	"nghìn",
	"triệu",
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
	"cũng",
	"nhưng",
	"nên",
	"vì",
	"do",
	"bởi",
	"như",
	"hay",
	"hoặc",
	"còn",
	"rất",
	"quá",
	"lại",
	"để",
	"vào",
	"ra",
	"lên",
	"xuống",
	"tới",
	"qua",
	"ở",
	"vụ",
	"việc",
	"sự",
	"hiện",
	"nay",
	"đây",
	"đó",
	"nào",
	"gì",
	"ai",
	"sao",
	"thế",
	"nhất",
	"hơn",
	"cùng",
	"giữa",
	"ngoài",
	"dưới",
	"mọi",
	"toàn",
	"bộ",
	"chỉ",
	"vẫn",
	"vừa",
	"ngay",
	"rồi",
	"lúc",
	"nơi",
	"chỗ",
	"cách",
	"bên",
	"đối",
	"tượng",
	"nhóm",
	"công",
	"dân",
	"tỉnh",
	"thành",
	"phố",
	"huyện",
	"xã",
	"phường",
	"khu",
	"vực",
	"địa",
	"bàn",
	"hồ",
	"sơ",
	"khủng",
	"hoảng",
	"truyền",
	"thông",
	"mạng",
	"hội",
	"báo",
	"chí",
	"chức",
	"tổ",
	"cơ",
	"quan",
	"hành",
	"vi",
	"phụ",
	"nữ",
	"liên",
	"năng",
	"lực",
	"trách",
	"nhiệm",
	"thời",
	"gian",
	"báo",
	"xác",
	"minh",
	"điều",
	"tra",
	"xử",
	"lý",
	"khách",
	"ban",
	"ngành",
	"cục",
	"sở",
	"chính",
	"phủ",
	"thủ",
	"tướng",
	"chủ",
	"tịch",
	"phó",
	"trưởng",
	"phòng",
	"giám",
	"đốc",
	"bổ",
	"nhậm",
	"giữ",
	"đầu",
	"cuối",
	"lần",
	"the",
	"and",
	"for",
	"with",
	"from",
	"that",
	"this",
	"into",
	"over",
	"after",
	"about"
]);
/** Generic multi-word Vietnamese administrative/filler compounds consumed atomically without becoming incident keywords. */
const GENERIC_COMPOUNDS = new Set([
	"tổ chức",
	"cơ quan",
	"chức năng",
	"phụ nữ",
	"công dân",
	"hành vi",
	"xử lý",
	"điều tra",
	"thông báo",
	"xác minh",
	"trách nhiệm",
	"thời gian",
	"liên quan",
	"đối tượng",
	"địa bàn",
	"cơ quan chức năng",
	"người phụ nữ",
	"nhóm người"
]);
/** Known Vietnamese incident & hospitality multi-word compounds worth preserving intact. */
const INCIDENT_COMPOUNDS = new Set([
	"xuất nhập cảnh",
	"khởi tố",
	"trái phép",
	"lưu trú",
	"cư trú",
	"quá hạn",
	"tạm giữ",
	"bắt giữ",
	"trục xuất",
	"nhập cảnh",
	"xuất cảnh",
	"an ninh",
	"cáp treo",
	"hòn thơm",
	"xếp hàng",
	"chặt chém",
	"hét giá",
	"tăng giá",
	"cúp điện",
	"mất điện",
	"mất nước",
	"tai nạn",
	"cháy nổ",
	"ô nhiễm",
	"rác thải",
	"ngập úng",
	"sạt lở",
	"sự cố",
	"quá tải",
	"kẹt xe",
	"ùn tắc",
	"hủy chuyến",
	"trễ chuyến",
	"ngộ độc",
	"lừa đảo",
	"tẩy chay",
	"mất tích",
	"sai phạm",
	"thu hồi",
	"hành hung",
	"đánh nhau",
	"mất cắp",
	"đình công",
	"vỡ trận",
	"hoàng hôn",
	"bãi sao",
	"an thới",
	"dương đông",
	"gành dầu",
	"bãi trường",
	"bãi kem",
	"cầu hôn",
	"nước ngoài",
	"ở lại",
	"chờ đợi",
	"dịch vụ",
	"giá vé",
	"nhà ga"
]);
function normalizeNfcLower(text) {
	return text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
}
function escapeRegExp$1(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
function containsWholeTerm(normalizedText, normalizedTerm) {
	if (!normalizedText || !normalizedTerm) return false;
	return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escapeRegExp$1(normalizedTerm)}(?=$|[^\\p{L}\\p{N}])`, "u").test(normalizedText);
}
function isCapitalizedToken(token) {
	if (token.length < 2) return false;
	const first = token[0];
	return first === first.toUpperCase() && first !== first.toLowerCase();
}
function extractProperNouns(rawText) {
	const results = [];
	const segments = rawText.normalize("NFC").split(/[.!?\n:;\-–—|()[\]"]+/);
	for (const seg of segments) {
		const words = seg.trim().split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter((w) => w.length >= 2);
		for (let i = 0; i < words.length; i += 1) {
			const w = words[i];
			const next = words[i + 1];
			if (isCapitalizedToken(w) && next && isCapitalizedToken(next)) {
				const pair = `${w} ${next}`;
				results.push(pair);
				i += 1;
				continue;
			}
			if (isCapitalizedToken(w) && (i > 0 || /[0-9]/.test(w) || w === w.toUpperCase() || w.length >= 6)) results.push(w);
		}
	}
	return results;
}
/**
* Extract anchor terms (geo/brand) and distinctive incident tokens from a case
* and its linked mentions, preserving Vietnamese diacritics and proper nouns.
*/
function extractCaseKeywords(incidentCase, linkedMentions = []) {
	const weightedSources = [
		{
			text: incidentCase.title || "",
			weight: 3
		},
		{
			text: incidentCase.summary || "",
			weight: 1.8
		},
		...linkedMentions.slice(0, 6).map((m) => ({
			text: m.title || "",
			weight: 1.5
		}))
	].filter((s) => s.text.trim().length > 0);
	const combinedNorm = normalizeNfcLower(weightedSources.map((s) => s.text).join(" . "));
	const anchorNormSet = /* @__PURE__ */ new Set();
	const anchorTerms = [];
	for (const anchor of MULTIWORD_ANCHORS) if (containsWholeTerm(combinedNorm, anchor.norm)) {
		anchorNormSet.add(anchor.norm);
		anchorTerms.push(anchor.display);
	}
	for (const [norm, display] of SINGLEWORD_ANCHORS.entries()) {
		if (anchorNormSet.has(`${norm} 2027`)) continue;
		if (containsWholeTerm(combinedNorm, norm) && !anchorNormSet.has(norm)) {
			anchorNormSet.add(norm);
			anchorTerms.push(display);
		}
	}
	const scores = /* @__PURE__ */ new Map();
	const bump = (rawTerm, delta, isCompound, isProper) => {
		const norm = normalizeNfcLower(rawTerm);
		if (!norm || norm.length < 3) return;
		if (anchorNormSet.has(norm)) return;
		if (VIETNAMESE_STOPWORDS.has(norm)) return;
		if (GENERIC_COMPOUNDS.has(norm)) return;
		if (/^\d+$/.test(norm)) return;
		const parts = norm.split(" ");
		if (parts.length === 1 && ANCHOR_SUBWORDS.has(parts[0])) return;
		if (parts.every((p) => VIETNAMESE_STOPWORDS.has(p) || ANCHOR_SUBWORDS.has(p))) return;
		const prev = scores.get(norm);
		if (prev) {
			prev.score += delta;
			if (isProper && !prev.isProper) {
				prev.display = rawTerm.trim();
				prev.isProper = true;
			}
		} else scores.set(norm, {
			display: rawTerm.trim(),
			score: delta,
			isCompound,
			isProper
		});
	};
	for (const src of weightedSources) {
		for (const proper of extractProperNouns(src.text)) {
			const norm = normalizeNfcLower(proper);
			if (!norm || anchorNormSet.has(norm) || VIETNAMESE_STOPWORDS.has(norm)) continue;
			const isCompound = norm.includes(" ");
			bump(proper, src.weight * (isCompound ? 2.6 : 2.4), isCompound, true);
		}
		const tokens = normalizeNfcLower(src.text).split(" ").filter(Boolean);
		const usedInCompound = /* @__PURE__ */ new Set();
		for (let i = 0; i < tokens.length - 2; i += 1) {
			if (usedInCompound.has(i) || usedInCompound.has(i + 1) || usedInCompound.has(i + 2)) continue;
			const triple = `${tokens[i]} ${tokens[i + 1]} ${tokens[i + 2]}`;
			if (GENERIC_COMPOUNDS.has(triple)) {
				usedInCompound.add(i);
				usedInCompound.add(i + 1);
				usedInCompound.add(i + 2);
				continue;
			}
			if (INCIDENT_COMPOUNDS.has(triple)) {
				bump(triple, src.weight * 2.7, true, false);
				usedInCompound.add(i);
				usedInCompound.add(i + 1);
				usedInCompound.add(i + 2);
			}
		}
		for (let i = 0; i < tokens.length - 1; i += 1) {
			if (usedInCompound.has(i) || usedInCompound.has(i + 1)) continue;
			const pair = `${tokens[i]} ${tokens[i + 1]}`;
			if (anchorNormSet.has(pair) || GENERIC_COMPOUNDS.has(pair)) {
				usedInCompound.add(i);
				usedInCompound.add(i + 1);
				continue;
			}
			if (INCIDENT_COMPOUNDS.has(pair)) {
				bump(pair, src.weight * 2.5, true, false);
				usedInCompound.add(i);
				usedInCompound.add(i + 1);
			}
		}
		for (let i = 0; i < tokens.length; i += 1) {
			if (usedInCompound.has(i)) continue;
			const tok = tokens[i];
			if (tok.length < 3 || VIETNAMESE_STOPWORDS.has(tok) || ANCHOR_SUBWORDS.has(tok)) continue;
			if (/^\d+$/.test(tok)) continue;
			const bonus = tok.length >= 6 ? 1.4 : 1;
			bump(tok, src.weight * bonus, false, false);
		}
	}
	const ranked = [...scores.entries()].sort((a, b) => {
		if (b[1].score !== a[1].score) return b[1].score - a[1].score;
		if (b[1].isProper !== a[1].isProper) return Number(b[1].isProper) - Number(a[1].isProper);
		if (b[1].isCompound !== a[1].isCompound) return Number(b[1].isCompound) - Number(a[1].isCompound);
		return b[0].length - a[0].length;
	});
	const distinctiveTerms = [];
	const coveredWords = /* @__PURE__ */ new Set();
	for (const [norm, entry] of ranked) {
		if (distinctiveTerms.length >= 8) break;
		const parts = norm.split(" ");
		if (parts.length === 1 && coveredWords.has(parts[0])) continue;
		distinctiveTerms.push(entry.display);
		for (const p of parts) coveredWords.add(p);
	}
	const primaryAnchor = anchorTerms[0];
	const topDistinctive = distinctiveTerms.slice(0, 3);
	const searchQueries = [];
	if (topDistinctive.length > 0) {
		const mainParts = [...topDistinctive.slice(0, 2)];
		if (primaryAnchor) mainParts.push(primaryAnchor);
		searchQueries.push(`${mainParts.join(" ")} when:14d`);
		if (distinctiveTerms.length >= 3) {
			const altParts = [distinctiveTerms[0], distinctiveTerms[2]];
			if (primaryAnchor) altParts.push(primaryAnchor);
			const altQuery = `${altParts.join(" ")} when:14d`;
			if (altQuery !== searchQueries[0]) searchQueries.push(altQuery);
		}
	} else if (primaryAnchor) searchQueries.push(`${primaryAnchor} when:14d`);
	else if (incidentCase.title.trim()) {
		const shortTitle = incidentCase.title.trim().split(/\s+/).slice(0, 6).join(" ");
		searchQueries.push(`${shortTitle} when:14d`);
	}
	const displayKeywords = [];
	const seenDisplay = /* @__PURE__ */ new Set();
	for (const term of [...distinctiveTerms.slice(0, 4), ...anchorTerms.slice(0, 2)]) {
		const key = normalizeNfcLower(term);
		if (!key || seenDisplay.has(key)) continue;
		seenDisplay.add(key);
		displayKeywords.push(term);
		if (displayKeywords.length >= 6) break;
	}
	const watchlistKeywords = [];
	const seenWatchlistBag = /* @__PURE__ */ new Set();
	const tryAddWatchlistPhrase = (parts) => {
		if (watchlistKeywords.length >= 4) return;
		const cleanedParts = parts.map((p) => p.trim()).filter(Boolean);
		if (cleanedParts.length < 2) return;
		const phrase = cleanedParts.join(" ").replace(/\s+/g, " ").trim();
		const normPhrase = normalizeNfcLower(phrase);
		if (!normPhrase) return;
		const words = normPhrase.split(" ").filter(Boolean);
		if (words.length < 2) return;
		if (anchorNormSet.has(normPhrase)) return;
		if (INCIDENT_COMPOUNDS.has(normPhrase) || GENERIC_COMPOUNDS.has(normPhrase)) return;
		if (words.every((w) => VIETNAMESE_STOPWORDS.has(w))) return;
		const bagKey = [...new Set(words)].sort().join(" ");
		if (seenWatchlistBag.has(bagKey)) return;
		seenWatchlistBag.add(bagKey);
		watchlistKeywords.push(phrase);
	};
	const topForWatchlist = distinctiveTerms.slice(0, 4);
	if (primaryAnchor && topForWatchlist.length > 0) {
		tryAddWatchlistPhrase([primaryAnchor, topForWatchlist[0]]);
		if (topForWatchlist.length >= 3) tryAddWatchlistPhrase([topForWatchlist[0], topForWatchlist[2]]);
		if (topForWatchlist.length >= 2) {
			tryAddWatchlistPhrase([
				topForWatchlist[1],
				topForWatchlist[0],
				primaryAnchor
			]);
			tryAddWatchlistPhrase([primaryAnchor, topForWatchlist[1]]);
		}
		if (topForWatchlist.length >= 3) tryAddWatchlistPhrase([primaryAnchor, topForWatchlist[2]]);
	} else if (topForWatchlist.length >= 2) {
		tryAddWatchlistPhrase([topForWatchlist[0], topForWatchlist[1]]);
		if (topForWatchlist.length >= 3) {
			tryAddWatchlistPhrase([topForWatchlist[0], topForWatchlist[2]]);
			tryAddWatchlistPhrase([topForWatchlist[1], topForWatchlist[2]]);
		}
	}
	if (watchlistKeywords.length === 0 && incidentCase.title.trim()) {
		const titleWords = incidentCase.title.normalize("NFC").trim().split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter((w) => w.length >= 2 && !VIETNAMESE_STOPWORDS.has(normalizeNfcLower(w)));
		if (titleWords.length >= 2) {
			const fallbackPhrase = titleWords.slice(0, 4).join(" ");
			const normFallback = normalizeNfcLower(fallbackPhrase);
			if (!anchorNormSet.has(normFallback) && !INCIDENT_COMPOUNDS.has(normFallback)) watchlistKeywords.push(fallbackPhrase);
		}
	}
	return {
		anchorTerms,
		distinctiveTerms,
		searchQueries,
		displayKeywords,
		watchlistKeywords
	};
}
function isSpecificDistinctiveTerm(term) {
	const norm = normalizeNfcLower(term);
	if (norm.includes(" ")) return true;
	if (norm.length >= 5) return true;
	if (isCapitalizedToken(term) && term.length >= 4) return true;
	return false;
}
/**
* Order-independent token-bag matching against extracted case keywords.
* Matches when text contains >= 2 distinctive tokens, OR 1 specific distinctive token + >= 1 anchor term.
*/
function matchesCaseTokens(text, extracted) {
	const normText = normalizeNfcLower(text);
	if (!normText) return false;
	const matchedDistinctive = [];
	for (const term of extracted.distinctiveTerms) {
		const normTerm = normalizeNfcLower(term);
		if (normTerm && containsWholeTerm(normText, normTerm)) matchedDistinctive.push(term);
	}
	let anchorHits = 0;
	for (const anchor of extracted.anchorTerms) {
		const normAnchor = normalizeNfcLower(anchor);
		if (normAnchor && containsWholeTerm(normText, normAnchor)) anchorHits += 1;
	}
	if (extracted.distinctiveTerms.length === 0) return anchorHits >= 1;
	if (matchedDistinctive.length >= 2) return true;
	if (matchedDistinctive.length === 1 && anchorHits >= 1) return isSpecificDistinctiveTerm(matchedDistinctive[0]);
	return false;
}
function normalizeTitleFingerprint(title) {
	return normalizeNfcLower(title).split(" ").filter((w) => w.length >= 2 && !VIETNAMESE_STOPWORDS.has(w)).slice(0, 12).join(" ");
}
function computeSpreadTrend(params) {
	const { totalRelated, newlyDiscoveredCount, tierBreakdown } = params;
	const tierDetail = `Tier 1: ${tierBreakdown.tier1}, Tier 2: ${tierBreakdown.tier2}, Tier 3: ${tierBreakdown.tier3}`;
	if (totalRelated >= 8 || tierBreakdown.tier1 >= 2) return {
		trend: "surging",
		trendReason: `Phát hiện ${totalRelated} bài liên quan (${tierDetail}; ${newlyDiscoveredCount} bài mới phát hiện) — độ lan truyền đang bùng phát trên các đầu báo trọng điểm, cần kích hoạt ứng phó ngay.`
	};
	if (totalRelated >= 3 || tierBreakdown.tier1 >= 1 || tierBreakdown.tier2 >= 2) return {
		trend: "rising",
		trendReason: `Phát hiện ${totalRelated} bài liên quan (${tierDetail}; ${newlyDiscoveredCount} bài mới phát hiện) — độ lan truyền đang tăng, cần bám sát diễn biến và chuẩn bị phát ngôn.`
	};
	return {
		trend: "calm",
		trendReason: `Phát hiện ${totalRelated} bài liên quan (${tierDetail}; ${newlyDiscoveredCount} bài mới phát hiện) — phạm vi lan truyền hiện đang ở mức ổn định.`
	};
}
async function fetchGoogleNewsLive(query, fetchImpl, signal) {
	const timeoutController = new AbortController();
	const timer = setTimeout(() => timeoutController.abort(), LIVE_RSS_TIMEOUT_MS);
	const combinedSignal = signal ? AbortSignal.any([signal, timeoutController.signal]) : timeoutController.signal;
	try {
		const res = await fetchImpl(buildGoogleNewsRssUrl(query), {
			signal: combinedSignal,
			headers: {
				"user-agent": "Mozilla/5.0 (compatible; GAIP-SocialListening/0.3)",
				accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8"
			}
		});
		if (!res.ok) return [];
		return parseFeedXml(await res.text(), {
			name: "Google News VN",
			isGoogleNews: true
		});
	} catch (err) {
		if (signal?.aborted) throw err;
		return [];
	} finally {
		clearTimeout(timer);
	}
}
function toRadarMention(mention, alreadyLinked) {
	const rawSnippet = (mention.summary || mention.content || "").replace(/\s+/g, " ").trim();
	const snippet = rawSnippet.length > 180 ? `${rawSnippet.slice(0, 179)}…` : rawSnippet;
	return {
		id: mention.id,
		title: mention.title,
		url: mention.url,
		sourceName: mention.publisher,
		channel: mention.channelType,
		tier: mention.publisherTier,
		sentiment: mention.sentiment,
		publishedDate: mention.publishedDate,
		alreadyLinked,
		...snippet ? { snippet } : {}
	};
}
/**
* Scan stored mentions (30-day window) + live Google News VN RSS using token-bag
* keyword matching to measure how widely an incident case is spreading.
*/
async function runSpreadRadar(input) {
	const now = input.now ?? /* @__PURE__ */ new Date();
	const scannedAt = toVietnamIso(now).iso;
	const lookbackDate = toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - REPO_LOOKBACK_DAYS * 24 * 3600 * 1e3)).date;
	const [linkedRecords, recentResult] = await Promise.all([input.incidentCase.mentionIds.length > 0 ? Promise.resolve(input.repo.getByIds(input.incidentCase.mentionIds)) : Promise.resolve([]), Promise.resolve(input.repo.query({
		dateFrom: lookbackDate,
		limit: 200
	}))]);
	const extracted = extractCaseKeywords(input.incidentCase, linkedRecords);
	const linkedIdSet = new Set(input.incidentCase.mentionIds);
	const linkedUrlSet = new Set(linkedRecords.map((m) => canonicalizeUrl(m.url)));
	const linkedTitleSet = new Set(linkedRecords.map((m) => normalizeTitleFingerprint(m.title)).filter(Boolean));
	let liveNormalized = [];
	const primaryQuery = extracted.searchQueries[0];
	if (primaryQuery && !input.signal?.aborted) try {
		liveNormalized = (input.liveFetcher ? await input.liveFetcher(primaryQuery, input.signal) : await fetchGoogleNewsLive(primaryQuery, input.fetchImpl ?? fetch, input.signal)).map((raw) => normalizeMention(raw, now));
	} catch (err) {
		if (input.signal?.aborted) throw err;
		liveNormalized = [];
	}
	const seenUrls = /* @__PURE__ */ new Set();
	const seenTitles = /* @__PURE__ */ new Set();
	const seenIds = /* @__PURE__ */ new Set();
	const matchedEntries = [];
	const tryAdd = (record, forceLinked) => {
		const canonUrl = canonicalizeUrl(record.url);
		const titleFp = normalizeTitleFingerprint(record.title);
		if (seenIds.has(record.id)) return;
		if (canonUrl && seenUrls.has(canonUrl)) return;
		if (titleFp && titleFp.length >= 12 && seenTitles.has(titleFp)) return;
		const alreadyLinked = forceLinked || linkedIdSet.has(record.id) || (canonUrl ? linkedUrlSet.has(canonUrl) : false) || (titleFp.length >= 12 ? linkedTitleSet.has(titleFp) : false);
		seenIds.add(record.id);
		if (canonUrl) seenUrls.add(canonUrl);
		if (titleFp && titleFp.length >= 12) seenTitles.add(titleFp);
		matchedEntries.push({
			record,
			alreadyLinked
		});
	};
	for (const m of linkedRecords) tryAdd(m, true);
	for (const m of recentResult.items) if (matchesCaseTokens(`${m.title} ${m.summary ?? ""} ${m.content}`, extracted)) tryAdd(m, false);
	for (const m of liveNormalized) if (matchesCaseTokens(`${m.title} ${m.content}`, extracted)) tryAdd(m, false);
	matchedEntries.sort((a, b) => {
		if (b.record.publishedDate !== a.record.publishedDate) return b.record.publishedDate.localeCompare(a.record.publishedDate);
		return a.record.publisherTier - b.record.publisherTier;
	});
	const tierBreakdown = {
		tier1: 0,
		tier2: 0,
		tier3: 0
	};
	const channelBreakdown = {
		press: 0,
		social: 0
	};
	let alreadyLinkedCount = 0;
	let newlyDiscoveredCount = 0;
	const discoveredMentions = [];
	const matchedMentions = matchedEntries.map(({ record, alreadyLinked }) => {
		if (record.publisherTier === 1) tierBreakdown.tier1 += 1;
		else if (record.publisherTier === 2) tierBreakdown.tier2 += 1;
		else tierBreakdown.tier3 += 1;
		if (record.channelType === "press") channelBreakdown.press += 1;
		else channelBreakdown.social += 1;
		if (alreadyLinked) alreadyLinkedCount += 1;
		else {
			newlyDiscoveredCount += 1;
			discoveredMentions.push(record);
		}
		return toRadarMention(record, alreadyLinked);
	});
	const totalRelated = matchedMentions.length;
	const { trend, trendReason } = computeSpreadTrend({
		totalRelated,
		newlyDiscoveredCount,
		tierBreakdown
	});
	return {
		radar: {
			caseId: input.incidentCase.id,
			scannedAt,
			keywordsUsed: extracted.displayKeywords,
			totalRelated,
			alreadyLinkedCount,
			newlyDiscoveredCount,
			tierBreakdown,
			channelBreakdown,
			trend,
			trendReason,
			matchedMentions
		},
		discoveredMentions
	};
}

//#endregion
//#region src/api/http.ts
/** JSON envelope helpers shared by the host routes. */
const NO_STORE_HEADERS = { "cache-control": "no-store" };
function jsonOk(data, status = 200) {
	return Response.json({
		ok: true,
		data
	}, {
		status,
		headers: NO_STORE_HEADERS
	});
}
function jsonError(status, code, message, details) {
	return Response.json({
		ok: false,
		error: {
			code,
			message,
			...details !== void 0 ? { details } : {}
		}
	}, {
		status,
		headers: NO_STORE_HEADERS
	});
}
/**
* Person acting on a request, for the case handling log. Behind Google Cloud IAP the proxy sets the
* signed-in user's address in `x-goog-authenticated-user-email`; otherwise the log says "Người dùng".
*/
function actorFromRequest(req) {
	const email = (req.headers.get("x-goog-authenticated-user-email")?.trim())?.replace(/^accounts\.google\.com:/i, "").trim();
	return email && email.length <= 120 ? email : "Người dùng";
}

//#endregion
//#region src/case-flow.ts
const CASE_STEPS = [
	"triage",
	"issue",
	"press",
	"decision",
	"close"
];
const RELEVANCE_LABEL = {
	direct: "Trực tiếp",
	indirect: "Gián tiếp",
	none: "Không liên quan"
};
const RESPONSE_OPTION_LABEL = {
	watch: "Theo dõi, chưa phát ngôn",
	prepare: "Chuẩn bị sẵn, chưa công bố",
	respond: "Đính chính hoặc ra phát ngôn"
};
/** A refused transition; `code` lets the API answer 4xx and lets tests assert the exact rule. */
var CaseFlowError = class extends Error {
	code;
	constructor(code, message) {
		super(message);
		this.name = "CaseFlowError";
		this.code = code;
	}
};
function stepIndex(step) {
	return CASE_STEPS.indexOf(step);
}
function laterStep(a, b) {
	return stepIndex(a) >= stepIndex(b) ? a : b;
}
/**
* Flow of a case. Cases stored before v0.5 have no `flow`: a case still `new` starts at screening,
* a `resolved` one is shown as closed, and any other status counts as already opened.
*/
function resolveFlow(item) {
	if (item.flow) return item.flow;
	if (item.status === "resolved") return {
		step: "close",
		rejectedMentionIds: [],
		tasks: [],
		log: [],
		closedAt: item.updatedAt,
		closeReason: "closed"
	};
	return {
		step: item.status === "new" ? "triage" : "issue",
		rejectedMentionIds: [],
		tasks: [],
		log: []
	};
}
function isOpened(flow) {
	return stepIndex(flow.step) >= stepIndex("issue") && !flow.closedAt;
}
function logEntry(flow, actor, kind, text, nowIso) {
	return {
		id: `log-${flow.log.length + 1}-${nowIso.replace(/\D/g, "").slice(0, 14)}`,
		at: nowIso,
		actor,
		kind,
		text
	};
}
function withLog(flow, actor, kind, text, nowIso) {
	return {
		...flow,
		log: [...flow.log, logEntry(flow, actor, kind, text, nowIso)]
	};
}
/** Starting flow for a case created from stored articles. */
function createFlow(actor, articleCount, nowIso) {
	return withLog({
		step: "triage",
		rejectedMentionIds: [],
		tasks: [],
		log: []
	}, actor, "created", `Tạo hồ sơ từ ${articleCount} bài đã lưu.`, nowIso);
}
function normalizeForMatch(text) {
	return text.normalize("NFC").toLowerCase().replace(/\s+/g, " ");
}
function escapeRegExp(value) {
	return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
/** Whole-phrase match with Unicode word boundaries, so "Sun Group" never matches "Samsung group". */
function containsPhrase(haystack, phrase) {
	const words = normalizeForMatch(phrase).replace(/[^\p{L}\p{N}\s]+/gu, " ").split(/\s+/).filter(Boolean);
	if (words.length === 0) return false;
	return new RegExp(`(?:^|[^\\p{L}\\p{N}])${words.map(escapeRegExp).join("\\s+")}(?=$|[^\\p{L}\\p{N}])`, "u").test(normalizeForMatch(haystack));
}
function textBasis(articles) {
	if (articles.length === 0) return "titles";
	const withText = articles.filter((a) => a.fullText.length > 0).length;
	if (withText === 0) return "titles";
	return withText === articles.length ? "full_text" : "mixed";
}
/**
* Brand relevance from what the articles say: a brand name anywhere in a title or text is direct,
* a brand-related place without a brand name is indirect, anything else is none. The unknowns list
* names what the stored text cannot answer.
*/
function assessRelevance(input) {
	const { articles } = input;
	const haystack = (a) => `${a.title}\n${a.fullText || a.content}`;
	const brandHits = /* @__PURE__ */ new Map();
	const placeHits = /* @__PURE__ */ new Map();
	for (const article of articles) {
		for (const term of input.brandKeywords) if (containsPhrase(haystack(article), term)) brandHits.set(term, [...brandHits.get(term) ?? [], article]);
		for (const term of input.brandLocations) if (containsPhrase(haystack(article), term)) placeHits.set(term, [...placeHits.get(term) ?? [], article]);
	}
	const basis = textBasis(articles);
	const reasons = [];
	const unknowns = [];
	let relevance = "none";
	if (brandHits.size > 0) {
		relevance = "direct";
		for (const [term, hits] of [...brandHits].slice(0, 3)) {
			const first = hits[0];
			reasons.push(`${hits.length} bài nhắc "${term}", ví dụ ${first.publisher}: "${first.title}".`);
		}
	} else if (placeHits.size > 0) {
		relevance = "indirect";
		for (const [term, hits] of [...placeHits].slice(0, 3)) reasons.push(`${hits.length}/${articles.length} bài nhắc địa bàn "${term}" nhưng không nhắc tên thương hiệu.`);
		unknowns.push("Chưa rõ đơn vị hoặc địa điểm trong sự việc có thuộc hệ thống của mình không.");
	} else reasons.push("Không bài nào nhắc thương hiệu hay địa bàn liên quan.");
	const withText = articles.filter((a) => a.fullText.length > 0).length;
	if (articles.length === 0) unknowns.push("Hồ sơ chưa có bài nào để xét.");
	else if (basis !== "full_text") unknowns.push(withText === 0 ? `Mới có tiêu đề của ${articles.length} bài, chưa đọc toàn văn; bài có thể nhắc thương hiệu ở phần nội dung.` : `Mới đọc toàn văn ${withText}/${articles.length} bài; các bài còn lại chỉ xét theo tiêu đề.`);
	return {
		relevance,
		reasons,
		unknowns,
		basis,
		assessedAt: input.nowIso
	};
}
/** Stores a fresh assessment; an earlier decision stays until the user decides again. */
function recordTriage(flow, triage) {
	const previous = flow.triage;
	return {
		...flow,
		triage: {
			...triage,
			...previous?.decision ? {
				decision: previous.decision,
				...previous.dismissReason ? { dismissReason: previous.dismissReason } : {},
				...previous.decidedAt ? { decidedAt: previous.decidedAt } : {},
				...previous.decidedBy ? { decidedBy: previous.decidedBy } : {}
			} : {}
		}
	};
}
/** "Mở hồ sơ", "Chỉ theo dõi" or "Bỏ qua"; ignoring requires a reason. */
function decideTriage(flow, input) {
	if (flow.closedAt) throw new CaseFlowError("ALREADY_CLOSED", "Hồ sơ đã đóng; mở lại hồ sơ trước khi sàng lọc.");
	const reason = input.reason?.trim() ?? "";
	if (input.decision === "dismiss" && reason.length < 3) throw new CaseFlowError("REASON_REQUIRED", "Bỏ qua hồ sơ cần ghi lý do.");
	const triage = {
		...flow.triage ?? {
			relevance: "none",
			reasons: [],
			unknowns: [],
			basis: "titles",
			assessedAt: input.nowIso
		},
		decision: input.decision,
		decidedAt: input.nowIso,
		decidedBy: input.actor,
		...input.decision === "dismiss" ? { dismissReason: reason } : {}
	};
	if (input.decision !== "dismiss") delete triage.dismissReason;
	if (input.decision === "open") return {
		flow: withLog({
			...flow,
			triage,
			step: laterStep(flow.step, "issue")
		}, input.actor, "triage", "Mở hồ sơ để xử lý.", input.nowIso),
		status: "verifying"
	};
	if (input.decision === "watch") return { flow: withLog({
		...flow,
		triage
	}, input.actor, "triage", "Chỉ theo dõi, chưa mở xử lý.", input.nowIso) };
	return {
		flow: withLog({
			...flow,
			triage,
			step: "close",
			closedAt: input.nowIso,
			closedBy: input.actor,
			closeReason: "dismissed"
		}, input.actor, "triage", `Bỏ qua hồ sơ. Lý do: ${reason}`, input.nowIso),
		status: "resolved"
	};
}
function normalizeQuote(text) {
	return text.normalize("NFC").toLowerCase().replace(/[“”"'‘’]/g, "").replace(/[\s ]+/g, " ").trim();
}
const MIN_QUOTE_CHARS = 8;
/**
* Keeps a statement only when at least one cited article exists and really contains the quoted
* passage (the full text when downloaded, otherwise the title). Everything else is returned in
* `unsupported` and never becomes a fact on screen.
*/
function validateStatements(raw, articles) {
	const statements = [];
	const unsupported = [];
	const cited = /* @__PURE__ */ new Set();
	for (const item of raw) {
		const text = item.text.trim();
		if (!text) continue;
		const sources = [];
		for (const source of item.sources) {
			const article = articles[source.n - 1];
			const quote = source.quote.trim();
			if (!article || quote.length < MIN_QUOTE_CHARS) continue;
			const raw$1 = `${article.title}\n${article.fullText}`;
			const needle = normalizeQuote(quote);
			if (!normalizeQuote(raw$1).includes(needle) && !normalizeQuote(formatIsoDatesInText(raw$1)).includes(needle)) continue;
			if (!sources.some((s) => s.mentionId === article.id && s.quote === quote)) {
				sources.push({
					mentionId: article.id,
					quote
				});
				cited.add(article.id);
			}
		}
		if (sources.length === 0) unsupported.push(text);
		else statements.push({
			id: `stmt-${statements.length + 1}`,
			text,
			sources
		});
	}
	return {
		statements,
		unsupported,
		basis: textBasis(articles.filter((a) => cited.has(a.id)))
	};
}
/** Stores a generated summary. Confirmation and verifier of an earlier summary do not carry over. */
function recordIssue(flow, input) {
	const issue = {
		statements: input.statements,
		unsupported: input.unsupported,
		unknowns: input.unknowns,
		basis: input.basis,
		generatedAt: input.nowIso,
		...input.model ? { model: input.model } : {},
		...flow.issue?.verifier ? { verifier: flow.issue.verifier } : {},
		...flow.issue?.verifierRequestedAt ? { verifierRequestedAt: flow.issue.verifierRequestedAt } : {}
	};
	const text = `Tạo tóm tắt: ${input.statements.length} ý có nguồn, ${input.unsupported.length} ý bị loại vì không có nguồn (${input.basis === "full_text" ? "đọc toàn văn" : input.basis === "mixed" ? "toàn văn một phần" : "chỉ theo tiêu đề"}).`;
	return withLog({
		...flow,
		issue
	}, input.actor, "issue", text, input.nowIso);
}
function assignVerifier(flow, verifier, actor, nowIso) {
	const name$1 = verifier.trim();
	if (!name$1) throw new CaseFlowError("REASON_REQUIRED", "Cần nhập người xác minh.");
	if (!flow.issue) throw new CaseFlowError("NO_STATEMENTS", "Chưa có tóm tắt để giao xác minh.");
	const issue = {
		...flow.issue,
		verifier: name$1,
		verifierRequestedAt: nowIso
	};
	return withLog({
		...flow,
		issue
	}, actor, "issue", `Giao ${name$1} xác minh các điều chưa rõ.`, nowIso);
}
function confirmIssue(flow, actor, nowIso) {
	if (!isOpened(flow)) throw new CaseFlowError("NOT_OPENED", "Cần mở hồ sơ ở bước Sàng lọc trước.");
	if (!flow.issue || flow.issue.statements.length === 0) throw new CaseFlowError("NO_STATEMENTS", "Chưa có ý nào có nguồn để xác nhận.");
	const issue = {
		...flow.issue,
		confirmedAt: nowIso,
		confirmedBy: actor
	};
	return withLog({
		...flow,
		issue,
		step: laterStep(flow.step, "press")
	}, actor, "issue", `Xác nhận tóm tắt (${issue.statements.length} ý).`, nowIso);
}
/** Articles oldest first; the first entry is the one the timeline marks as "đầu tiên". */
function sortTimeline(articles) {
	return [...articles].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt) || a.id.localeCompare(b.id));
}
/** Articles the latest radar scan suggested that are neither in the case nor rejected. */
function pendingSuggestions(item, flow) {
	let radar;
	for (const draft of item.drafts) if (draft.kind === "spread_radar") radar = draft.data;
	if (!radar) return [];
	const linked = new Set(item.mentionIds);
	const rejected = new Set(flow.rejectedMentionIds);
	return radar.matchedMentions.filter((m) => !linked.has(m.id) && !rejected.has(m.id));
}
function rejectSuggestion(flow, mentionId, actor, title, nowIso) {
	if (flow.rejectedMentionIds.includes(mentionId)) return flow;
	return withLog({
		...flow,
		rejectedMentionIds: [...flow.rejectedMentionIds, mentionId]
	}, actor, "press", `Loại bài gợi ý: ${title}`, nowIso);
}
function logArticlesAttached(flow, titles, how, actor, nowIso) {
	if (titles.length === 0) return flow;
	const verb = how === "accepted" ? "Nhận bài gợi ý" : "Thêm bài từ link";
	return withLog(flow, actor, "press", titles.length === 1 ? `${verb}: ${titles[0]}` : `${verb}: ${titles.length} bài.`, nowIso);
}
/** Suggested response from relevance, severity and whether the issue was confirmed. */
function suggestDecision(flow, severity) {
	const relevance = flow.triage?.relevance;
	const confirmed = Boolean(flow.issue?.confirmedAt);
	if (relevance === "direct" && severity >= 2) return {
		option: "respond",
		reason: "Bài báo nhắc trực tiếp thương hiệu và hồ sơ ở cấp cảnh báo từ 2 trở lên; nên có phát ngôn hoặc đính chính."
	};
	if (relevance === "direct") return {
		option: "prepare",
		reason: "Bài báo nhắc trực tiếp thương hiệu nhưng mức độ còn thấp; nên soạn sẵn phát ngôn, chưa công bố."
	};
	return {
		option: "watch",
		reason: relevance === "indirect" ? "Chỉ liên quan gián tiếp (cùng địa bàn), chưa bài nào nhắc thương hiệu. Lên tiếng lúc này có thể tự gắn mình vào vụ việc." : confirmed ? "Tóm tắt đã xác nhận không có ý nào nhắc thương hiệu." : "Chưa có căn cứ cho thấy sự việc đụng tới thương hiệu."
	};
}
function decideResponse(flow, severity, input) {
	if (!isOpened(flow)) throw new CaseFlowError("NOT_OPENED", "Cần mở hồ sơ ở bước Sàng lọc trước.");
	const suggestion = suggestDecision(flow, severity);
	const note = input.note?.trim();
	const decision = {
		option: input.option,
		suggested: suggestion.option,
		suggestedReason: suggestion.reason,
		...note ? { note } : {},
		decidedAt: input.nowIso,
		decidedBy: input.actor,
		...flow.decision?.option === input.option && flow.decision.draftId ? { draftId: flow.decision.draftId } : {}
	};
	return {
		flow: withLog({
			...flow,
			decision,
			step: laterStep(flow.step, "close")
		}, input.actor, "decision", `Quyết định: ${RESPONSE_OPTION_LABEL[input.option]}${input.option === suggestion.option ? " (đúng gợi ý)" : ` (gợi ý là: ${RESPONSE_OPTION_LABEL[suggestion.option]})`}.`, input.nowIso),
		status: input.option === "watch" ? "verifying" : "mitigating"
	};
}
function linkDecisionDraft(flow, draftId, actor, nowIso) {
	if (!flow.decision) throw new CaseFlowError("NOT_OPENED", "Chọn cách xử lý trước khi soạn nháp.");
	return withLog({
		...flow,
		decision: {
			...flow.decision,
			draftId
		}
	}, actor, "decision", `AI soạn nháp cho phương án "${RESPONSE_OPTION_LABEL[flow.decision.option]}" từ tóm tắt và dòng thời gian báo chí.`, nowIso);
}
const DUE_RE = /^\d{4}-\d{2}-\d{2}$/;
function addTask(flow, input) {
	const title = input.title.trim();
	if (!title) throw new CaseFlowError("EMPTY_TITLE", "Việc cần làm không được để trống.");
	const assignee = input.assignee?.trim();
	const due = input.due?.trim();
	if (due && !DUE_RE.test(due)) throw new CaseFlowError("EMPTY_TITLE", "Hạn phải có dạng YYYY-MM-DD.");
	const task = {
		id: `task-${flow.tasks.reduce((max, t) => Math.max(max, Number(/(\d+)$/.exec(t.id)?.[1] ?? 0)), 0) + 1}`,
		title,
		...assignee ? { assignee } : {},
		...due ? { due } : {},
		done: false,
		createdAt: input.nowIso
	};
	return withLog({
		...flow,
		tasks: [...flow.tasks, task]
	}, input.actor, "task", `Thêm việc: ${title}${assignee ? ` · ${assignee}` : ""}${due ? ` · hạn ${formatDay(due)}` : ""}.`, input.nowIso);
}
function setTaskDone(flow, taskId, done, actor, nowIso) {
	const task = flow.tasks.find((t) => t.id === taskId);
	if (!task) throw new CaseFlowError("NOT_FOUND", `Không tìm thấy việc '${taskId}'.`);
	if (task.done === done) return flow;
	const tasks = flow.tasks.map((t) => {
		if (t.id !== taskId) return t;
		const { doneAt: _doneAt, ...rest } = t;
		return done ? {
			...rest,
			done,
			doneAt: nowIso
		} : {
			...rest,
			done
		};
	});
	return withLog({
		...flow,
		tasks
	}, actor, "task", `${done ? "Hoàn thành" : "Mở lại"} việc: ${task.title}.`, nowIso);
}
function removeTask(flow, taskId, actor, nowIso) {
	const task = flow.tasks.find((t) => t.id === taskId);
	if (!task) throw new CaseFlowError("NOT_FOUND", `Không tìm thấy việc '${taskId}'.`);
	return withLog({
		...flow,
		tasks: flow.tasks.filter((t) => t.id !== taskId)
	}, actor, "task", `Xóa việc: ${task.title}.`, nowIso);
}
function logAlertSent(flow, alert, actor, nowIso) {
	return withLog(flow, actor, "alert", `Gửi cảnh báo cấp ${alert.level}${alert.webhookSent ? " qua Webhook" : " trong ứng dụng (Webhook chưa gửi)"}.`, nowIso);
}
function closeCase(flow, input) {
	if (flow.closedAt) throw new CaseFlowError("ALREADY_CLOSED", "Hồ sơ đã đóng.");
	if (!isOpened(flow)) throw new CaseFlowError("NOT_OPENED", "Hồ sơ chưa mở xử lý; dùng \"Bỏ qua\" ở bước Sàng lọc.");
	const open = flow.tasks.filter((t) => !t.done).length;
	if (open > 0 && !input.acknowledgeOpenTasks) throw new CaseFlowError("TASKS_OPEN", `Còn ${open} việc chưa xong. Xác nhận đóng khi còn việc dở.`);
	return {
		flow: withLog({
			...flow,
			step: "close",
			closedAt: input.nowIso,
			closedBy: input.actor,
			closeReason: "closed",
			closeSummary: input.summary
		}, input.actor, "close", open > 0 ? `Đóng hồ sơ khi còn ${open} việc dở.` : "Đóng hồ sơ.", input.nowIso),
		status: "resolved"
	};
}
function reopenCase(flow, actor, nowIso) {
	if (!flow.closedAt) throw new CaseFlowError("NOT_CLOSED", "Hồ sơ chưa đóng.");
	const { closedAt: _closedAt, closedBy: _closedBy, closeReason: _closeReason, closeSummary: _closeSummary, ...rest } = flow;
	const opened = flow.triage?.decision === "open" || flow.closeReason === "closed";
	return {
		flow: withLog({
			...rest,
			step: opened ? "issue" : "triage"
		}, actor, "reopen", "Mở lại hồ sơ.", nowIso),
		status: opened ? "verifying" : "new"
	};
}
function formatDay(isoDate) {
	const [y, m, d] = isoDate.slice(0, 10).split("-");
	return y && m && d ? `${d}/${m}/${y}` : isoDate;
}
/** dd/MM/yyyy HH:mm in Vietnam time (+07:00) for an ISO timestamp. */
function formatVietnamDateTime(iso) {
	const ms = Date.parse(iso);
	if (!Number.isFinite(ms)) return iso;
	const shifted = new Date(ms + 7 * 36e5).toISOString();
	return `${formatDay(shifted.slice(0, 10))} ${shifted.slice(11, 16)}`;
}
/** One-page Markdown summary written when the case is closed. */
function buildCloseSummary(input) {
	const { flow } = input;
	const timeline = sortTimeline(input.articles);
	const first = timeline[0];
	const last = timeline[timeline.length - 1];
	const outlets = [...new Set(timeline.map((a) => a.publisher))];
	const lines = [`# Tổng kết hồ sơ sự vụ: ${input.title}`, ""];
	lines.push(`- Mức độ: cấp ${input.severity} · Đóng lúc ${formatVietnamDateTime(input.nowIso)}`);
	if (first && last) {
		lines.push(`- Bài đầu tiên: ${formatVietnamDateTime(first.publishedAt)} (${first.publisher}) · bài mới nhất: ${formatVietnamDateTime(last.publishedAt)} (${last.publisher})`);
		lines.push(`- ${timeline.length} bài từ ${outlets.length} báo`);
	}
	if (flow.triage) lines.push(`- Liên quan thương hiệu: ${RELEVANCE_LABEL[flow.triage.relevance]}`);
	lines.push("", "## Chuyện gì đã xảy ra");
	if (flow.issue && flow.issue.statements.length > 0) {
		flow.issue.statements.forEach((s, i) => {
			const refs = s.sources.map((src) => input.articles.find((a) => a.id === src.mentionId)).filter((a) => Boolean(a)).map((a) => a.publisher);
			lines.push(`${i + 1}. ${s.text} (${[...new Set(refs)].join(", ")})`);
		});
		if (!flow.issue.confirmedAt) lines.push("", "_Tóm tắt chưa được xác nhận._");
	} else lines.push("Chưa có tóm tắt có nguồn.");
	if (flow.issue && flow.issue.unknowns.length > 0) lines.push("", "## Điều còn chưa rõ", ...flow.issue.unknowns.map((u) => `- ${u}`));
	lines.push("", "## Quyết định");
	lines.push(flow.decision ? `${RESPONSE_OPTION_LABEL[flow.decision.option]} (${flow.decision.decidedBy}, ${formatVietnamDateTime(flow.decision.decidedAt)})${flow.decision.note ? `. Ghi chú: ${flow.decision.note}` : ""}` : "Không ghi nhận quyết định.");
	const done = flow.tasks.filter((t) => t.done);
	const open = flow.tasks.filter((t) => !t.done);
	lines.push("", `## Việc đã làm (${done.length}/${flow.tasks.length})`);
	for (const task of flow.tasks) lines.push(`- [${task.done ? "x" : " "}] ${task.title}${task.assignee ? ` · ${task.assignee}` : ""}${task.due ? ` · hạn ${formatDay(task.due)}` : ""}`);
	if (open.length > 0) lines.push(`_Đóng khi còn ${open.length} việc chưa xong._`);
	lines.push("", `Cảnh báo đã gửi: ${input.alertCount}.`);
	return lines.join("\n");
}

//#endregion
//#region src/pipeline/article-text.ts
/** Longest article body kept per article; matches the limit of the `listening_enrich_article` tool. */
const MAX_ARTICLE_CHARS = 12e3;
/** Shorter extracted text is treated as a failed extraction (cookie wall, paywall or stub page). */
const MIN_ARTICLE_CHARS = 200;
/** Stored text at least this long counts as the article's full text. */
const FULL_TEXT_MIN_CHARS = 300;
const FETCH_TIMEOUT_MS = 12e3;
const MAX_REDIRECTS = 5;
const MAX_BYTES = 3 * 1024 * 1024;
const USER_AGENT = "Mozilla/5.0 (compatible; GAIP-SocialListening/0.5)";
const MAX_PARAGRAPH_GAP = 3e3;
const GOOGLE_DECODE_GAP_MS = 800;
const GOOGLE_DECODE_RETRY_MS = [2e3, 5e3];
const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** Tail of the queue that serialises Google News decodes so parallel workers do not trip its rate limit. */
let googleDecodeQueue = Promise.resolve();
const GOOGLE_BLOCK_MS = 9e4;
/** Epoch ms until which decodes fail at once because Google kept answering HTTP 429. */
let googleBlockedUntil = 0;
function isGoogleNewsLink(rawUrl) {
	try {
		const parsed = new URL(rawUrl);
		return parsed.hostname.toLowerCase() === "news.google.com" && /\/(rss\/)?articles\//.test(parsed.pathname);
	} catch {
		return false;
	}
}
/** The stored text counts as full text only when it is long enough to be an article body. */
function fullTextOf(mention) {
	return mention.mediaText.trim().length >= FULL_TEXT_MIN_CHARS ? mention.mediaText.trim() : "";
}
function withTimeout(signal, ms) {
	const timeout = AbortSignal.timeout(ms);
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
async function readText(response) {
	const { bytes } = await readResponseBytesLimited(response, MAX_BYTES);
	if (isBinaryPayload(bytes)) throw new Error("Phản hồi là dữ liệu nhị phân, không phải trang bài viết.");
	return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}
async function fetchHtml(startUrl, options) {
	const skipDnsLookup = options.fetchImpl !== fetch;
	const signal = withTimeout(options.signal, FETCH_TIMEOUT_MS);
	let current = startUrl;
	for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
		await assertSafePublicUrl(current, false, { skipDnsLookup });
		const res = await options.fetchImpl(current, {
			signal,
			redirect: "manual",
			headers: {
				"user-agent": USER_AGENT,
				accept: "text/html,application/xhtml+xml"
			}
		});
		if (res.status >= 300 && res.status < 400) {
			const location = res.headers.get("location");
			if (!location) throw new Error(`Phản hồi HTTP ${res.status} thiếu địa chỉ chuyển hướng.`);
			current = new URL(location, current).toString();
			continue;
		}
		if (!res.ok) throw new Error(`Máy chủ báo chí trả về HTTP ${res.status}.`);
		return {
			html: await readText(res),
			finalUrl: current
		};
	}
	throw new Error("Quá nhiều lần chuyển hướng khi tải bài viết.");
}
/**
* Resolves a Google News article link to the publisher's address. Google serves a page carrying a
* signature and timestamp for the article; posting them to its public `batchexecute` endpoint
* returns the original address. No account or API key is involved.
*/
function decodeGoogleNewsUrl(url, options) {
	const sleep = options.sleep ?? defaultSleep;
	const run = googleDecodeQueue.then(async () => {
		if (Date.now() < googleBlockedUntil) throw new Error("Google News đang giới hạn tốc độ (HTTP 429); thử lại sau ít phút.");
		for (let attempt = 0;; attempt += 1) try {
			return await decodeGoogleNewsUrlOnce(url, options);
		} catch (error) {
			const retryMs = GOOGLE_DECODE_RETRY_MS[attempt];
			if (!(error instanceof GoogleRateLimitError)) throw error;
			if (retryMs === void 0) {
				googleBlockedUntil = Date.now() + GOOGLE_BLOCK_MS;
				throw error;
			}
			await sleep(retryMs);
		}
	});
	googleDecodeQueue = run.then(() => sleep(GOOGLE_DECODE_GAP_MS), () => sleep(GOOGLE_DECODE_GAP_MS));
	return run;
}
/** Google answered HTTP 429; the decode may succeed after a pause. */
var GoogleRateLimitError = class extends Error {};
async function decodeGoogleNewsUrlOnce(url, options) {
	const id = new URL(url).pathname.split("/").filter(Boolean).pop() ?? "";
	if (!id) throw new Error("Link Google News không có mã bài.");
	const page = await fetchHtml(`https://news.google.com/rss/articles/${encodeURIComponent(id)}?hl=vi&gl=VN&ceid=VN:vi`, options);
	const signature = /data-n-a-sg="([^"]+)"/.exec(page.html)?.[1];
	const timestamp = /data-n-a-ts="([^"]+)"/.exec(page.html)?.[1];
	if (!signature || !timestamp) throw new Error("Google News không trả thông tin để giải mã link bài gốc.");
	const inner = JSON.stringify([
		"garturlreq",
		[
			[
				"X",
				"X",
				["X", "X"],
				null,
				null,
				1,
				1,
				"VN:vi",
				null,
				1,
				null,
				null,
				null,
				null,
				null,
				0,
				1
			],
			"X",
			"X",
			1,
			[
				1,
				1,
				1
			],
			1,
			1,
			null,
			0,
			0,
			null,
			0
		],
		id,
		Number(timestamp),
		signature
	]);
	const body = `f.req=${encodeURIComponent(JSON.stringify([[[
		"Fbv4je",
		inner,
		null,
		"generic"
	]]]))}`;
	const res = await options.fetchImpl("https://news.google.com/_/DotsSplashUi/data/batchexecute", {
		method: "POST",
		signal: withTimeout(options.signal, FETCH_TIMEOUT_MS),
		headers: {
			"user-agent": USER_AGENT,
			"content-type": "application/x-www-form-urlencoded;charset=UTF-8"
		},
		body
	});
	if (res.status === 429) throw new GoogleRateLimitError("Google News đang giới hạn tốc độ (HTTP 429); thử lại sau ít phút.");
	if (!res.ok) throw new Error(`Google News trả về HTTP ${res.status} khi giải mã link.`);
	const resolved = parseBatchExecuteUrl(await res.text());
	if (!resolved) throw new Error("Không giải mã được link bài gốc từ Google News.");
	return resolved;
}
/** Reads the address out of a `batchexecute` reply: `[["wrb.fr","Fbv4je","[\"garturlres\",\"<url>\",1]"]]`. */
function parseBatchExecuteUrl(raw) {
	for (const line of raw.split("\n")) {
		if (!line.startsWith("[[")) continue;
		try {
			const outer = JSON.parse(line);
			const first = Array.isArray(outer) ? outer[0] : void 0;
			const payload = Array.isArray(first) ? first[2] : void 0;
			if (typeof payload !== "string") continue;
			const inner = JSON.parse(payload);
			if (Array.isArray(inner) && inner[0] === "garturlres" && typeof inner[1] === "string" && /^https?:\/\//.test(inner[1])) return inner[1];
		} catch {}
	}
	return null;
}
function stripTags(fragment) {
	return decodeHtmlEntities(fragment.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}
function findString(node, key) {
	if (!node || typeof node !== "object") return void 0;
	if (Array.isArray(node)) {
		for (const child of node) {
			const found = findString(child, key);
			if (found) return found;
		}
		return;
	}
	const record = node;
	const own = record[key];
	if (typeof own === "string" && own.trim().length > 0) return own;
	for (const value of Object.values(record)) {
		const found = findString(value, key);
		if (found) return found;
	}
}
function metaContent(html, key) {
	for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
		if (/\b(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase() !== key) continue;
		const content = /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(tag);
		const value = decodeHtmlEntities(content?.[1] ?? content?.[2] ?? "").trim();
		if (value) return value;
	}
}
const EXCLUDED_PARAGRAPH_CLASS = /related|box-category|trimline|expire|hidden|txtalert|comment|copyright/i;
function collectParagraphs(html) {
	const out = [];
	let cursor = 0;
	while (cursor < html.length) {
		const open = html.indexOf("<p", cursor);
		if (open === -1) break;
		const afterName = html[open + 2];
		if (afterName !== ">" && afterName !== " " && afterName !== "\n" && afterName !== "	") {
			cursor = open + 2;
			continue;
		}
		const tagEnd = html.indexOf(">", open);
		const close = tagEnd === -1 ? -1 : html.indexOf("</p>", tagEnd);
		if (tagEnd === -1 || close === -1) break;
		const text = stripTags(html.slice(tagEnd + 1, close));
		if (text.length >= 30 && !EXCLUDED_PARAGRAPH_CLASS.test(html.slice(open, tagEnd))) out.push({
			start: open,
			end: close + 4,
			text
		});
		cursor = close + 4;
	}
	return out;
}
/** Picks the largest run of nearby paragraphs, which is the article body rather than menus or related-story lists. */
function bodyFromParagraphs(html) {
	let best = [];
	let bestChars = 0;
	let run = [];
	let runChars = 0;
	let previousEnd = -1;
	const flush = () => {
		if (runChars > bestChars) {
			best = run;
			bestChars = runChars;
		}
		run = [];
		runChars = 0;
	};
	for (const paragraph of collectParagraphs(html)) {
		if (previousEnd !== -1 && paragraph.start - previousEnd > MAX_PARAGRAPH_GAP) flush();
		run.push(paragraph.text);
		runChars += paragraph.text.length;
		previousEnd = paragraph.end;
	}
	flush();
	return best.join("\n");
}
/** Extracts the article body and basic metadata from a publisher page. `text` is empty when no body is found. */
function extractArticle(html) {
	let jsonLdBody;
	let jsonLdDate;
	for (const block of html.matchAll(/<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) try {
		const parsed = JSON.parse(block[1] ?? "");
		jsonLdBody ??= findString(parsed, "articleBody");
		jsonLdDate ??= findString(parsed, "datePublished");
	} catch {}
	const cleaned = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|noscript|svg|iframe|header|footer|nav|aside|form)\b[\s\S]*?<\/\1>/gi, " ");
	const fromLd = jsonLdBody ? stripTags(jsonLdBody.replace(/<\/p>|<br\s*\/?>/gi, "\n")) : "";
	const text = (fromLd.length >= MIN_ARTICLE_CHARS ? fromLd : bodyFromParagraphs(cleaned)).slice(0, MAX_ARTICLE_CHARS);
	const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1];
	const title = metaContent(html, "og:title") ?? (titleTag ? stripTags(titleTag) : void 0);
	const publisher = metaContent(html, "og:site_name");
	const publishedAt = metaContent(html, "article:published_time") ?? jsonLdDate;
	return {
		text,
		...title ? { title } : {},
		...publisher ? { publisher } : {},
		...publishedAt ? { publishedAt } : {}
	};
}
/** Downloads one article and returns its body text. Throws a Vietnamese message when the page cannot be read. */
async function fetchArticle(url, options) {
	const { html, finalUrl } = await fetchHtml(isGoogleNewsLink(url) ? await decodeGoogleNewsUrl(url, options) : url, options);
	const article = extractArticle(html);
	if (article.text.length < MIN_ARTICLE_CHARS) throw new Error("Trang báo không trả nội dung bài (có thể bị chặn truy cập hoặc yêu cầu đăng nhập).");
	return {
		...article,
		finalUrl
	};
}

//#endregion
//#region src/storage/case-update.ts
const chains = /* @__PURE__ */ new WeakMap();
/**
* Applies `mutate` to the stored case read at the moment of writing, never to a copy read before a
* slow step (AI drafting, a radar scan, a webhook call). Without this, saving the result of a slow
* step wrote the whole old copy back and undid status or person-in-charge edits made meanwhile.
*
* Calls for the same case run one after another inside this process. Hosts that run several
* instances against one Firestore or BigQuery store still have a window of one read-write pair.
*
* @returns the saved case, or `undefined` when the case no longer exists (it is not re-created).
*/
async function updateCaseAtomically(workflow, caseId, mutate) {
	let perStore = chains.get(workflow);
	if (!perStore) {
		perStore = /* @__PURE__ */ new Map();
		chains.set(workflow, perStore);
	}
	const run = (perStore.get(caseId) ?? Promise.resolve()).catch(() => void 0).then(async () => {
		const fresh = await workflow.getCase(caseId);
		if (!fresh) return void 0;
		const next = await mutate(fresh);
		return workflow.upsertCase(next);
	});
	perStore.set(caseId, run);
	try {
		return await run;
	} finally {
		if (perStore.get(caseId) === run) perStore.delete(caseId);
	}
}

//#endregion
//#region src/api/case-flow.ts
/** Brand names and places used for screening when the plugin config does not list any. */
const DEFAULT_BRAND_KEYWORDS = [
	"Sun Group",
	"Sungroup",
	"Sun World",
	"Sun Property",
	"Sun Hospitality",
	"Sun Premier Village"
];
const DEFAULT_BRAND_LOCATIONS = ["Phú Quốc", "APEC"];
const TEXT_FETCH_CONCURRENCY = 4;
const MAX_TEXTS_PER_CALL = 20;
const MAX_CASE_ARTICLES = 200;
const flowOpSchema = z.discriminatedUnion("op", [
	z.object({ op: z.literal("assess_triage") }),
	z.object({
		op: z.literal("decide_triage"),
		decision: triageDecisionSchema,
		reason: z.string().optional()
	}),
	z.object({ op: z.literal("load_texts") }),
	z.object({ op: z.literal("generate_issue") }),
	z.object({
		op: z.literal("assign_verifier"),
		verifier: z.string()
	}),
	z.object({ op: z.literal("confirm_issue") }),
	z.object({
		op: z.literal("review_suggestion"),
		mentionId: z.string().min(1),
		accept: z.boolean()
	}),
	z.object({
		op: z.literal("add_link"),
		url: z.string().min(1)
	}),
	z.object({
		op: z.literal("decide_response"),
		option: caseResponseOptionSchema,
		note: z.string().optional()
	}),
	z.object({ op: z.literal("draft_response") }),
	z.object({
		op: z.literal("add_task"),
		title: z.string(),
		assignee: z.string().optional(),
		due: z.string().optional()
	}),
	z.object({
		op: z.literal("set_task"),
		taskId: z.string().min(1),
		done: z.boolean()
	}),
	z.object({
		op: z.literal("remove_task"),
		taskId: z.string().min(1)
	}),
	z.object({
		op: z.literal("close"),
		acknowledgeOpenTasks: z.boolean().optional()
	}),
	z.object({ op: z.literal("reopen") })
]);
function toFlowArticle(m) {
	return {
		id: m.id,
		title: m.title,
		publisher: m.publisher,
		url: m.url,
		publishedAt: m.publishedAt,
		publishedDate: m.publishedDate,
		content: m.content,
		fullText: fullTextOf(m)
	};
}
function toCaseArticleDto(m) {
	const text = fullTextOf(m);
	return {
		id: m.id,
		title: m.title,
		publisher: m.publisher,
		url: m.url,
		publishedAt: m.publishedAt,
		publishedDate: m.publishedDate,
		hasFullText: text.length > 0,
		textChars: text.length
	};
}
async function loadCaseMentions(runtime, item) {
	const ids = item.mentionIds.slice(0, MAX_CASE_ARTICLES);
	if (ids.length === 0) return [];
	return [...runtime.mentionsAsync ? await runtime.mentionsAsync.getByIds(ids) : runtime.repo.getByIds(ids)].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt) || a.id.localeCompare(b.id));
}
/** Case with the flow filled in for cases stored before v0.5; the stored case is not changed. */
function withResolvedFlow(item) {
	return {
		...item,
		flow: resolveFlow(item)
	};
}
async function describeCase(runtime, item) {
	const mentions = await loadCaseMentions(runtime, item);
	return {
		case: withResolvedFlow(item),
		articles: mentions.map(toCaseArticleDto)
	};
}
async function saveMentionText(runtime, id, text) {
	if (runtime.mentionsAsync) await runtime.mentionsAsync.updateMediaText(id, text);
	else runtime.repo.updateMediaText(id, text);
}
/**
* Downloads full text for articles that have none and stores it in the article's `mediaText`.
* Articles already holding full text are skipped, so a repeat call only retries failures.
*/
async function loadArticleTexts(runtime, mentions, signal) {
	const missing = mentions.filter((m) => m.channelType === "press" && !fullTextOf(m)).slice(0, MAX_TEXTS_PER_CALL);
	const results = [];
	let cursor = 0;
	const worker = async () => {
		while (cursor < missing.length) {
			const mention = missing[cursor++];
			signal?.throwIfAborted();
			try {
				const article = await fetchArticle(mention.url, {
					fetchImpl: runtime.fetchImpl,
					signal
				});
				await saveMentionText(runtime, mention.id, article.text);
				mention.mediaText = article.text;
				results.push({
					id: mention.id,
					title: mention.title,
					ok: true,
					chars: article.text.length
				});
			} catch (error) {
				if (signal?.aborted) throw error;
				results.push({
					id: mention.id,
					title: mention.title,
					ok: false,
					error: error instanceof Error ? error.message : String(error)
				});
			}
		}
	};
	await Promise.all(Array.from({ length: Math.min(TEXT_FETCH_CONCURRENCY, missing.length) }, worker));
	return results;
}
/** Maps a refused transition to a 4xx answer; anything else is left to the caller's error handling. */
function flowErrorResponse(error) {
	if (error instanceof CaseFlowError) return jsonError(error.code === "NOT_FOUND" ? 404 : 409, `CASE_${error.code}`, error.message);
	return null;
}
function applyMutation(item, mutation, nowIso) {
	return {
		...item,
		flow: mutation.flow,
		...mutation.status ? { status: mutation.status } : {},
		updatedAt: nowIso
	};
}
function applyFlow(item, flow, nowIso) {
	return {
		...item,
		flow,
		updatedAt: nowIso
	};
}
function hostnameLabel(url) {
	try {
		return new URL(url).hostname.replace(/^www\./, "");
	} catch {
		return "Không rõ nguồn";
	}
}
function buildDraftContext(item, flow, mentions) {
	const timeline = sortTimeline(mentions.map(toFlowArticle));
	const lines = [`Hồ sơ: ${item.title}`];
	const issue = flow.issue;
	if (issue && issue.statements.length > 0) {
		lines.push(`Các ý ${issue.confirmedAt ? "đã được xác nhận" : "CHƯA được xác nhận"} (mỗi ý có bài nguồn):`);
		issue.statements.forEach((s, i) => {
			const cites = s.sources.map((src) => timeline.find((a) => a.id === src.mentionId)).filter((a) => Boolean(a)).map((a) => `${a.publisher} ${formatVietnamDateTime(a.publishedAt)}`);
			lines.push(`${i + 1}. ${s.text} [${cites.join("; ")}]`);
		});
		if (issue.unknowns.length > 0) lines.push(`Điều chưa rõ: ${issue.unknowns.join("; ")}`);
	}
	if (timeline.length > 0) {
		const first = timeline[0];
		const last = timeline[timeline.length - 1];
		lines.push(`Báo chí: ${timeline.length} bài từ ${new Set(timeline.map((a) => a.publisher)).size} báo; bài đầu tiên ${formatVietnamDateTime(first.publishedAt)} (${first.publisher}), bài mới nhất ${formatVietnamDateTime(last.publishedAt)} (${last.publisher}).`);
	}
	if (flow.triage) lines.push(`Liên quan thương hiệu: ${flow.triage.relevance}. ${flow.triage.reasons.join(" ")}`);
	if (flow.decision?.note) lines.push(`Ghi chú người xử lý: ${flow.decision.note}`);
	return lines.join("\n");
}
/**
* Runs one flow operation. Slow work (downloads, AI) happens before the write; the write itself is
* applied to the case as stored at that moment, so edits made meanwhile are kept.
*/
async function runFlowOp(env, op) {
	const { runtime, caseId, actor, nowIso, signal } = env;
	const workflow = runtime.workflow;
	if (!workflow) return jsonError(503, "WORKFLOW_UNAVAILABLE", "Kho trạng thái Hồ sơ sự vụ chưa được khởi tạo.");
	const existing = await workflow.getCase(caseId);
	if (!existing) return jsonError(404, "NOT_FOUND", `Không tìm thấy Hồ sơ sự vụ '${caseId}'.`);
	const save = async (mutate) => {
		const saved = await updateCaseAtomically(workflow, caseId, mutate);
		if (!saved) throw new CaseFlowError("NOT_FOUND", `Hồ sơ '${caseId}' đã bị xóa.`);
		return saved;
	};
	const respond = async (saved, extra = {}) => jsonOk({
		...await describeCase(runtime, saved),
		...extra
	});
	const flowOf = (fresh) => resolveFlow(fresh);
	try {
		switch (op.op) {
			case "assess_triage": {
				const triage = assessRelevance({
					articles: (await loadCaseMentions(runtime, existing)).map(toFlowArticle),
					brandKeywords: runtime.config.brandKeywords ?? DEFAULT_BRAND_KEYWORDS,
					brandLocations: runtime.config.brandLocations ?? DEFAULT_BRAND_LOCATIONS,
					nowIso
				});
				return respond(await save((fresh) => applyFlow(fresh, recordTriage(flowOf(fresh), triage), nowIso)));
			}
			case "decide_triage": return respond(await save((fresh) => applyMutation(fresh, decideTriage(flowOf(fresh), {
				decision: op.decision,
				reason: op.reason,
				actor,
				nowIso
			}), nowIso)));
			case "load_texts": return respond(existing, { textResults: await loadArticleTexts(runtime, await loadCaseMentions(runtime, existing), signal) });
			case "generate_issue": {
				if (!runtime.actionEngine) return jsonError(503, "AI_UNAVAILABLE", "Động cơ AI chưa được khởi tạo trên GenAI Platform.");
				const mentions = await loadCaseMentions(runtime, existing);
				if (mentions.length === 0) return jsonError(409, "CASE_NO_ARTICLES", "Hồ sơ chưa có bài nào để tóm tắt.");
				const articles = mentions.map(toFlowArticle);
				const draft = await runtime.actionEngine.generateCaseIssue({
					incidentTitle: existing.title,
					articles: articles.map((a) => ({
						publisher: a.publisher,
						publishedAt: formatVietnamDateTime(a.publishedAt),
						title: a.title,
						text: a.fullText
					})),
					signal
				});
				const checked = validateStatements(draft.statements, articles);
				const withoutText = articles.filter((a) => !a.fullText).length;
				const unknowns = [...draft.unknowns.map((u) => u.trim()).filter(Boolean)];
				if (withoutText > 0) unknowns.push(withoutText === articles.length ? `Chưa đọc được toàn văn bài nào; các ý chỉ dựa trên tiêu đề (${articles.length} bài).` : `Chưa đọc được toàn văn ${withoutText}/${articles.length} bài; các bài đó chỉ dựa trên tiêu đề.`);
				const model = runtime.actionEngine.getCurrentModelLabel();
				return respond(await save((fresh) => applyFlow(fresh, recordIssue(flowOf(fresh), {
					statements: checked.statements,
					unsupported: checked.unsupported,
					unknowns,
					basis: withoutText === 0 ? "full_text" : withoutText === articles.length ? "titles" : "mixed",
					...model ? { model } : {},
					actor,
					nowIso
				}), nowIso)));
			}
			case "assign_verifier": return respond(await save((fresh) => {
				return applyFlow(fresh, addTask(assignVerifier(flowOf(fresh), op.verifier, actor, nowIso), {
					title: "Xác minh các điều chưa rõ trong tóm tắt hồ sơ",
					assignee: op.verifier,
					actor,
					nowIso
				}), nowIso);
			}));
			case "confirm_issue": return respond(await save((fresh) => applyFlow(fresh, confirmIssue(flowOf(fresh), actor, nowIso), nowIso)));
			case "review_suggestion": {
				if (!op.accept) {
					const radarTitle = pendingSuggestions(existing, flowOf(existing)).find((m) => m.id === op.mentionId)?.title ?? op.mentionId;
					return respond(await save((fresh) => applyFlow(fresh, rejectSuggestion(flowOf(fresh), op.mentionId, actor, radarTitle, nowIso), nowIso)));
				}
				const suggestion = pendingSuggestions(existing, flowOf(existing)).find((m) => m.id === op.mentionId);
				if (!suggestion) return jsonError(404, "NOT_FOUND", "Bài gợi ý này không còn trong danh sách chờ duyệt.");
				if ((runtime.mentionsAsync ? await runtime.mentionsAsync.getByIds([suggestion.id]) : runtime.repo.getByIds([suggestion.id])).length === 0) {
					const record = {
						...normalizeMention({
							source: "rss_news",
							channelType: suggestion.channel,
							publisher: suggestion.sourceName,
							publisherTier: suggestion.tier,
							url: suggestion.url,
							title: suggestion.title,
							content: suggestion.snippet ?? "",
							publishedAtRaw: suggestion.publishedDate
						}, new Date(nowIso)),
						id: suggestion.id
					};
					if (runtime.mentionsAsync) await runtime.mentionsAsync.upsertMany([record]);
					else runtime.repo.upsertMany([record]);
				}
				return respond(await save((fresh) => {
					const mentionIds = fresh.mentionIds.includes(suggestion.id) ? fresh.mentionIds : [...fresh.mentionIds, suggestion.id];
					const drafts = fresh.drafts.map((d) => d.kind === "spread_radar" ? {
						...d,
						data: {
							...d.data,
							matchedMentions: d.data.matchedMentions.map((m) => m.id === suggestion.id ? {
								...m,
								alreadyLinked: true
							} : m)
						}
					} : d);
					return {
						...applyFlow(fresh, logArticlesAttached(flowOf(fresh), [suggestion.title], "accepted", actor, nowIso), nowIso),
						mentionIds,
						drafts
					};
				}));
			}
			case "add_link": {
				let target;
				try {
					target = new URL(op.url.trim());
				} catch {
					return jsonError(400, "INVALID_INPUT", "Link không hợp lệ. Hãy dán địa chỉ đầy đủ bắt đầu bằng http hoặc https.");
				}
				const article = await fetchArticle(target.toString(), {
					fetchImpl: runtime.fetchImpl,
					signal
				});
				const record = normalizeMention({
					source: "rss_news",
					channelType: "press",
					publisher: article.publisher ?? hostnameLabel(article.finalUrl),
					url: target.toString(),
					title: article.title ?? hostnameLabel(article.finalUrl),
					content: article.text.slice(0, 400),
					mediaText: article.text,
					publishedAtRaw: article.publishedAt ?? null
				}, new Date(nowIso));
				if (runtime.mentionsAsync) await runtime.mentionsAsync.upsertMany([record]);
				else runtime.repo.upsertMany([record]);
				const stored = (runtime.mentionsAsync ? await runtime.mentionsAsync.getByIds([record.id]) : runtime.repo.getByIds([record.id]))[0] ?? record;
				const alreadyIn = existing.mentionIds.includes(stored.id);
				return respond(await save((fresh) => {
					const base = fresh.mentionIds.includes(stored.id) ? fresh.mentionIds : [...fresh.mentionIds, stored.id];
					return {
						...applyFlow(fresh, alreadyIn ? flowOf(fresh) : logArticlesAttached(flowOf(fresh), [stored.title], "pasted", actor, nowIso), nowIso),
						mentionIds: base
					};
				}), { addedArticle: {
					...toCaseArticleDto(stored),
					dateUncertain: stored.dateUncertain,
					alreadyInCase: alreadyIn
				} });
			}
			case "decide_response": return respond(await save((fresh) => applyMutation(fresh, decideResponse(flowOf(fresh), fresh.severity, {
				option: op.option,
				note: op.note,
				actor,
				nowIso
			}), nowIso)));
			case "draft_response": {
				const flow = flowOf(existing);
				if (flow.decision?.option !== "prepare" && flow.decision?.option !== "respond") return jsonError(409, "CASE_NO_DECISION", "Chỉ soạn nháp khi đã chọn \"Chuẩn bị sẵn\" hoặc \"Đính chính hoặc ra phát ngôn\".");
				if (!runtime.actionEngine) return jsonError(503, "AI_UNAVAILABLE", "Động cơ AI chưa được khởi tạo trên GenAI Platform.");
				const mentions = await loadCaseMentions(runtime, existing);
				const pack = await runtime.actionEngine.generateCrisisPack({
					incidentTitle: existing.title,
					mentions: mentions.map((m) => ({
						...m,
						content: fullTextOf(m) || m.content
					})),
					caseContext: [`Phương án đã chọn: ${flow.decision.option === "respond" ? "đính chính hoặc ra phát ngôn" : "chuẩn bị sẵn, chưa công bố"}.`, buildDraftContext(existing, flow, mentions)].join("\n"),
					signal
				});
				const model = runtime.actionEngine.getCurrentModelLabel();
				const draft = {
					id: `draft-${randomUUID().slice(0, 8)}`,
					kind: "crisis_pack",
					createdAt: nowIso,
					...model ? { model } : {},
					data: pack
				};
				return respond(await save((fresh) => {
					const checklist = fresh.checklist.length > 0 ? fresh.checklist : pack.checklist.map((item, idx) => ({
						id: `chk-${idx + 1}-${randomUUID().slice(0, 6)}`,
						window: item.window,
						department: item.department,
						action: item.action,
						done: item.done ?? false
					}));
					return {
						...applyFlow(fresh, linkDecisionDraft(flowOf(fresh), draft.id, actor, nowIso), nowIso),
						checklist,
						drafts: [...fresh.drafts, draft]
					};
				}));
			}
			case "add_task": return respond(await save((fresh) => applyFlow(fresh, addTask(flowOf(fresh), {
				title: op.title,
				assignee: op.assignee,
				due: op.due,
				actor,
				nowIso
			}), nowIso)));
			case "set_task": return respond(await save((fresh) => applyFlow(fresh, setTaskDone(flowOf(fresh), op.taskId, op.done, actor, nowIso), nowIso)));
			case "remove_task": return respond(await save((fresh) => applyFlow(fresh, removeTask(flowOf(fresh), op.taskId, actor, nowIso), nowIso)));
			case "close": {
				const mentions = await loadCaseMentions(runtime, existing);
				return respond(await save((fresh) => {
					const flow = flowOf(fresh);
					return applyMutation(fresh, closeCase(flow, {
						actor,
						nowIso,
						summary: buildCloseSummary({
							title: fresh.title,
							severity: fresh.severity,
							flow,
							articles: mentions.map(toFlowArticle),
							alertCount: fresh.alertIds.length,
							nowIso
						}),
						acknowledgeOpenTasks: op.acknowledgeOpenTasks
					}), nowIso);
				}));
			}
			case "reopen": return respond(await save((fresh) => applyMutation(fresh, reopenCase(flowOf(fresh), actor, nowIso), nowIso)));
		}
	} catch (error) {
		const refused = flowErrorResponse(error);
		if (refused) return refused;
		if (error instanceof ActionEngineError) return jsonError(error.code === "LLM_ABORTED" ? 499 : error.code === "LLM_UNAVAILABLE" || error.code === "MODEL_UNAVAILABLE" ? 503 : 502, error.code, error.message);
		if (signal?.aborted) return jsonError(499, "ABORTED", "Yêu cầu đã bị hủy.");
		if (op.op === "add_link") return jsonError(422, "ARTICLE_UNREADABLE", `Không đọc được bài từ link này: ${error instanceof Error ? error.message : String(error)}`);
		throw error;
	}
}
/** Records a sent alert in the case's handling log. Dry runs and suppressed duplicates are not logged. */
async function logCaseAlert(runtime, caseId, alert, actor, nowIso) {
	const workflow = runtime.workflow;
	if (!workflow) return;
	await updateCaseAtomically(workflow, caseId, (fresh) => {
		const flow = logAlertSent(resolveFlow(fresh), alert, actor, nowIso);
		return {
			...fresh,
			alertIds: fresh.alertIds.includes(alert.alertId) ? fresh.alertIds : [...fresh.alertIds, alert.alertId],
			flow,
			updatedAt: nowIso
		};
	});
}

//#endregion
//#region src/pipeline/health-score.ts
/** Brand health is computed over articles published within this many days before now. */
const HEALTH_WINDOW_DAYS = 7;
/** Below this many analyzed articles no score is reported. */
const HEALTH_MIN_ANALYZED = 20;
/** Ids whose manual override changes a label that the score reads. */
function healthOverrideIds(overrides) {
	return overrides.filter((o) => o.sentiment !== void 0 || o.crisisLevel !== void 0).map((o) => o.mentionId);
}
function computeBrandHealth(groups, overrides) {
	const overrideById = new Map(overrides.map((o) => [o.mentionId, o]));
	const bySentiment = {
		positive: 0,
		neutral: 0,
		negative: 0
	};
	let total = 0;
	let highCrisis = 0;
	for (const group of groups) {
		const override = group.id === null ? void 0 : overrideById.get(group.id);
		const sentiment = override?.sentiment ?? group.sentiment;
		total += group.count;
		if (sentiment) bySentiment[sentiment] += group.count;
		if ((override?.crisisLevel ?? group.crisisLevel) >= 2) highCrisis += group.count;
	}
	const { positive, neutral, negative } = bySentiment;
	const analyzed = positive + neutral + negative;
	if (analyzed < HEALTH_MIN_ANALYZED) return {
		score: null,
		analyzed,
		total
	};
	const base = (positive * 100 + neutral * 65 + negative * 10) / analyzed;
	const crisisPenalty = Math.min(35, highCrisis * 8);
	return {
		score: Math.max(0, Math.min(100, Math.round(base - crisisPenalty))),
		analyzed,
		total
	};
}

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
const WEBHOOK_TIMEOUT_MS$1 = 1e4;
const TEAMS_WORKFLOW_URL_RE$1 = /logic\.azure\.com|powerplatform\.com|environment\.api\.powerplatform/i;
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
function buildWebhookPayload$1(webhookUrl, data) {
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
	if (TEAMS_WORKFLOW_URL_RE$1.test(webhookUrl)) return {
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
				description: "Danh sách ID bài viết liên quan trong kho dữ liệu Lắng nghe dư luận."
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
			const mentions = await (runtime.mentionsAsync ?? runtime.repo).getByIds(args.mentionIds);
			const clusterId = args.clusterId?.trim() || mentions[0]?.eventClusterId || createHash("sha256").update(title.toLowerCase()).digest("hex").slice(0, 10);
			const level = args.level;
			const dedupKey = buildAlertDedupKey(clusterId, level, vn.date);
			const webhookUrl = await resolveCredentialRef(runtime.ctx, credentialRef(runtime.config.webhookUrlEnv));
			exec.signal.throwIfAborted();
			if (!args.dryRun) {
				const existing = findBlockingAlert(runtime.watchlists.listAlerts(), clusterId, level, vn.date, Boolean(webhookUrl));
				if (existing) {
					const reason = existing.level > level ? `Sự vụ (${clusterId}) đã được cảnh báo ở mức cao hơn (Cấp ${existing.level}) lúc ${formatIsoDatesInText(existing.sentAt)}; đã chặn gửi hạ cấp (Cấp ${level}).` : `Sự vụ (${clusterId}) mức Cấp ${level} đã được cảnh báo lúc ${formatIsoDatesInText(existing.sentAt)}; đã chặn gửi trùng.`;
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
			const formattedText = formatIsoDatesInText([
				headline,
				`Thời gian: ${vn.iso}`,
				`Tóm tắt: ${summary}`,
				args.recommendedAction ? `Đề xuất xử lý: ${args.recommendedAction}` : "",
				topLinks ? `Nguồn tiêu biểu:\n${topLinks}` : ""
			].filter(Boolean).join("\n"));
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
				const timer = setTimeout(() => timeoutController.abort(), WEBHOOK_TIMEOUT_MS$1);
				const combinedSignal = AbortSignal.any([exec.signal, timeoutController.signal]);
				try {
					const payload = buildWebhookPayload$1(webhookUrl, {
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
					if (timeoutController.signal.aborted) webhookWarning = ` Gửi webhook quá thời gian chờ (${WEBHOOK_TIMEOUT_MS$1 / 1e3}s).`;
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
	const watchlists = (await (runtime.workflow ?? runtime.watchlists).listWatchlists()).filter((w) => w.enabled);
	if (watchlists.length === 0) return {
		fetched: 0,
		inserted: 0,
		preliminaryLevel: 0,
		alertSent: false,
		failedSources: [],
		skippedSources: [],
		warningSources: []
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
	const failedSources = [];
	const skippedSources = [];
	const warningSources = [];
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
			if (res.skipped) skippedSources.push(source);
			if (res.warning) {
				warningSources.push(source);
				runtime.ctx.logger.warn(`gaip-social-listening automatic poll source ${source}: ${res.warning}`);
			}
			rawItems.push(...res.items);
		} catch (error) {
			if (signal.aborted) throw error;
			failedSources.push(source);
			runtime.ctx.logger.warn(`gaip-social-listening poller adapter '${source}' failed:`, error);
		}
	}
	const now = /* @__PURE__ */ new Date();
	const normalized = rawItems.map((item) => normalizeMention(item, now));
	const window48h = computeClusterWindowStartIso(normalized, now);
	signal.throwIfAborted();
	const mentionRepo = runtime.mentionsAsync ?? runtime.repo;
	assignEventClusters(normalized, await mentionRepo.findRecentForClustering(window48h, 200));
	const summary = await mentionRepo.upsertMany(normalized);
	const currentFrom = toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 6 * 3600 * 1e3)).iso;
	const currentTo = toVietnamIso(now).iso;
	const baselineFrom = toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 78 * 3600 * 1e3)).iso;
	const currentCount = await mentionRepo.countByPublishedWindow(currentFrom, currentTo);
	const baselineWindowAvg = await mentionRepo.countByPublishedWindow(baselineFrom, currentFrom) / 12;
	const recentQuery = await mentionRepo.query({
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
		if (!await (runtime.workflow ?? runtime.watchlists).findAlertByDedupKey(dedupKey)) {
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
			await (runtime.workflow ?? runtime.watchlists).recordAlert(alert);
			alertSent = true;
		}
	}
	return {
		fetched: rawItems.length,
		inserted: summary.inserted,
		preliminaryLevel: metrics.preliminaryLevel,
		alertSent,
		failedSources,
		skippedSources,
		warningSources
	};
}
/**
* Start a lightweight background polling loop inside `ctx.effect()` that cleanly
* aborts and clears its interval when the plugin unloads.
*/
function startBackgroundPoller(runtime) {
	const value = (field) => typeof field === "object" && field !== null && "get" in field ? field.get() : field;
	let reconfigure = () => {};
	runtime.ctx.on("loader/volatile-update", () => reconfigure());
	runtime.ctx.effect(() => {
		let timer;
		let controller = new AbortController();
		let running = false;
		let enabled;
		let minutes;
		const configure = () => {
			const nextEnabled = value(runtime.config.enableBackgroundPoller);
			const nextMinutes = value(runtime.config.pollIntervalMinutes);
			if (nextEnabled === enabled && nextMinutes === minutes) return;
			if (timer) clearInterval(timer);
			controller.abort();
			controller = new AbortController();
			enabled = nextEnabled;
			minutes = nextMinutes;
			if (!enabled) return;
			const activeController = controller;
			const tick = () => {
				if (running || activeController.signal.aborted) return;
				running = true;
				runtime.ctx.logger.info(`gaip-social-listening automatic poll started intervalMinutes=${nextMinutes}`);
				runPollerCycle(runtime, activeController.signal).then((result) => {
					if (!activeController.signal.aborted) runtime.ctx.logger.info(`gaip-social-listening automatic poll completed fetched=${result.fetched} inserted=${result.inserted} preliminaryLevel=${result.preliminaryLevel} alertSent=${result.alertSent} failedSources=${result.failedSources.join(",") || "none"} skippedSources=${result.skippedSources.join(",") || "none"} warningSources=${result.warningSources.join(",") || "none"}`);
				}).catch((error) => {
					if (!activeController.signal.aborted) runtime.ctx.logger.warn("gaip-social-listening automatic poll failed:", error);
				}).finally(() => {
					running = false;
				});
			};
			timer = setInterval(tick, nextMinutes * 60 * 1e3);
			if (typeof timer.unref === "function") timer.unref();
		};
		reconfigure = configure;
		configure();
		return () => {
			reconfigure = () => {};
			controller.abort();
			if (timer) clearInterval(timer);
		};
	}, "gaip-social-listening: background poller");
}

//#endregion
//#region src/storage/bigquery-repo.ts
const DEFAULT_BQ_DATASET = "marcom_social_listening";
const DEFAULT_BQ_LOCATION = "asia-southeast1";
const BQ_MENTIONS_TABLE = "gaip_sl_mentions";
const BQ_DIGESTS_TABLE = "gaip_sl_digests";
const BQ_API_BASE$1 = "https://bigquery.googleapis.com/bigquery/v2";
const SAFE_BQ_IDENT_RE$1 = /^[A-Za-z0-9_-]+$/;
const MENTIONS_TABLE_SCHEMA = { fields: [
	{
		name: "id",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "source",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "channel_type",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "publisher",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "publisher_tier",
		type: "INT64",
		mode: "REQUIRED"
	},
	{
		name: "url",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "canonical_url",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "title",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "content",
		type: "STRING",
		mode: "NULLABLE"
	},
	{
		name: "media_type",
		type: "STRING",
		mode: "NULLABLE"
	},
	{
		name: "media_text",
		type: "STRING",
		mode: "NULLABLE"
	},
	{
		name: "published_at",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "published_date",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "date_uncertain",
		type: "BOOL",
		mode: "REQUIRED"
	},
	{
		name: "collected_at",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "updated_at",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "read_count",
		type: "INT64",
		mode: "NULLABLE"
	},
	{
		name: "engagement_total",
		type: "INT64",
		mode: "REQUIRED"
	},
	{
		name: "metric_source",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "analysis_status",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "is_relevant",
		type: "BOOL",
		mode: "NULLABLE"
	},
	{
		name: "is_old_recycled",
		type: "BOOL",
		mode: "REQUIRED"
	},
	{
		name: "sentiment",
		type: "STRING",
		mode: "NULLABLE"
	},
	{
		name: "crisis_level",
		type: "INT64",
		mode: "REQUIRED"
	},
	{
		name: "topic",
		type: "STRING",
		mode: "NULLABLE"
	},
	{
		name: "event_cluster_id",
		type: "STRING",
		mode: "NULLABLE"
	},
	{
		name: "summary",
		type: "STRING",
		mode: "NULLABLE"
	}
] };
const DIGESTS_TABLE_SCHEMA = { fields: [
	{
		name: "id",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "title",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "date_from",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "date_to",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "generated_at",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "total_articles",
		type: "INT64",
		mode: "REQUIRED"
	},
	{
		name: "markdown",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "html",
		type: "STRING",
		mode: "NULLABLE"
	},
	{
		name: "report_meta_json",
		type: "STRING",
		mode: "NULLABLE"
	}
] };
function assertSafeIdentifier$1(value, label) {
	const trimmed = value.trim();
	if (!SAFE_BQ_IDENT_RE$1.test(trimmed)) throw new Error(`Invalid BigQuery ${label}: "${value}"`);
	return trimmed;
}
function toStringOrEmpty$1(v) {
	return v === null || v === void 0 ? "" : String(v);
}
function toNullableString$1(v) {
	return v === null || v === void 0 ? null : String(v);
}
function toNumber$1(v, fallback = 0) {
	if (v === null || v === void 0 || v === "") return fallback;
	const n = Number(v);
	return Number.isFinite(n) ? n : fallback;
}
function toNullableNumber(v) {
	if (v === null || v === void 0 || v === "") return null;
	const n = Number(v);
	return Number.isFinite(n) ? n : null;
}
function toBool(v) {
	if (typeof v === "boolean") return v;
	if (typeof v === "number") return v !== 0;
	if (typeof v === "string") return v.toLowerCase() === "true" || v === "1";
	return false;
}
function toNullableBool(v) {
	if (v === null || v === void 0) return null;
	return toBool(v);
}
function parseBqRows$1(response) {
	const fields = response.schema?.fields ?? [];
	return (response.rows ?? []).map((row) => {
		const obj = {};
		for (let i = 0; i < fields.length; i += 1) {
			const field = fields[i];
			if (!field) continue;
			obj[field.name] = row.f[i]?.v ?? null;
		}
		return obj;
	});
}
function rowToMention(row) {
	const tierNum = toNumber$1(row.publisher_tier, 3);
	const crisisNum = toNumber$1(row.crisis_level, 0);
	return {
		id: toStringOrEmpty$1(row.id),
		source: toStringOrEmpty$1(row.source),
		channelType: toStringOrEmpty$1(row.channel_type),
		publisher: toStringOrEmpty$1(row.publisher),
		publisherTier: tierNum === 1 || tierNum === 2 ? tierNum : 3,
		url: toStringOrEmpty$1(row.url),
		canonicalUrl: toStringOrEmpty$1(row.canonical_url),
		title: toStringOrEmpty$1(row.title),
		content: toStringOrEmpty$1(row.content),
		mediaType: toStringOrEmpty$1(row.media_type) || "none",
		mediaText: toStringOrEmpty$1(row.media_text),
		publishedAt: toStringOrEmpty$1(row.published_at),
		publishedDate: toStringOrEmpty$1(row.published_date),
		dateUncertain: toBool(row.date_uncertain),
		collectedAt: toStringOrEmpty$1(row.collected_at),
		readCount: toNullableNumber(row.read_count),
		engagementTotal: toNumber$1(row.engagement_total, 0),
		metricSource: toStringOrEmpty$1(row.metric_source) || "unavailable",
		analysisStatus: toStringOrEmpty$1(row.analysis_status) || "pending",
		isRelevant: toNullableBool(row.is_relevant),
		isOldRecycled: toBool(row.is_old_recycled),
		sentiment: toNullableString$1(row.sentiment),
		crisisLevel: Math.max(0, Math.min(3, crisisNum)),
		topic: toNullableString$1(row.topic),
		eventClusterId: toNullableString$1(row.event_cluster_id),
		summary: toNullableString$1(row.summary)
	};
}
function mentionToBqJson(m, updatedAt) {
	return {
		id: m.id,
		source: m.source,
		channel_type: m.channelType,
		publisher: m.publisher,
		publisher_tier: m.publisherTier,
		url: m.url,
		canonical_url: m.canonicalUrl,
		title: m.title,
		content: m.content,
		media_type: m.mediaType,
		media_text: m.mediaText,
		published_at: m.publishedAt,
		published_date: m.publishedDate,
		date_uncertain: m.dateUncertain,
		collected_at: m.collectedAt,
		updated_at: updatedAt,
		read_count: m.readCount,
		engagement_total: m.engagementTotal,
		metric_source: m.metricSource,
		analysis_status: m.analysisStatus,
		is_relevant: m.isRelevant,
		is_old_recycled: m.isOldRecycled,
		sentiment: m.sentiment,
		crisis_level: m.crisisLevel,
		topic: m.topic,
		event_cluster_id: m.eventClusterId,
		summary: m.summary
	};
}
function strParam$1(name$1, value) {
	return {
		name: name$1,
		parameterType: { type: "STRING" },
		parameterValue: { value }
	};
}
function intParam$1(name$1, value) {
	return {
		name: name$1,
		parameterType: { type: "INT64" },
		parameterValue: { value: String(Math.trunc(value)) }
	};
}
function strArrayParam$1(name$1, values) {
	return {
		name: name$1,
		parameterType: {
			type: "ARRAY",
			arrayType: { type: "STRING" }
		},
		parameterValue: { arrayValues: values.map((v) => ({ value: v })) }
	};
}
/**
* Shared daily press report aggregation logic matching SqliteMentionRepository semantics.
* Never fabricates `readCount` (`null` when unavailable) and transparently lists `metricSources`.
*/
function buildDailyPressReportFromMentions(candidates, options) {
	const includeUnanalyzed = options.includeUnanalyzed === true;
	const excludeDateUncertain = options.excludeDateUncertain !== false;
	const normalizedKeywords = (options.keywords ?? []).map((kw) => kw.trim().normalize("NFC").toLowerCase()).filter(Boolean);
	const includedMentions = [];
	let dateUncertainExcluded = 0;
	for (const m of candidates) {
		if (m.publishedDate < options.dateFrom || m.publishedDate > options.dateTo) continue;
		if (m.isOldRecycled) continue;
		if (includeUnanalyzed) {
			if (m.isRelevant !== true && m.analysisStatus !== "pending") continue;
		} else if (m.isRelevant !== true) continue;
		if ((options.channelType === "press" || options.channelType === "social") && m.channelType !== options.channelType) continue;
		if (normalizedKeywords.length > 0) {
			const haystack = `${m.title}\n${m.content}\n${m.topic ?? ""}`.normalize("NFC").toLowerCase();
			if (!normalizedKeywords.some((kw) => haystack.includes(kw))) continue;
		}
		if (excludeDateUncertain && m.dateUncertain) {
			dateUncertainExcluded += 1;
			continue;
		}
		includedMentions.push(m);
	}
	includedMentions.sort((a, b) => {
		if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel;
		if (a.publisherTier !== b.publisherTier) return a.publisherTier - b.publisherTier;
		if (b.engagementTotal !== a.engagementTotal) return b.engagementTotal - a.engagementTotal;
		return b.publishedAt.localeCompare(a.publishedAt);
	});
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
	}
	const consolidated = consolidateMentionClusters(includedMentions);
	for (const [clusterKey, items] of consolidated.entries()) {
		const first = items[0];
		let rep = first;
		let engagement = 0;
		let readCount = null;
		let maxCrisis = first.crisisLevel;
		for (const m of items) {
			engagement += m.engagementTotal;
			if (m.readCount !== null) readCount = (readCount ?? 0) + m.readCount;
			if (m.crisisLevel > maxCrisis) maxCrisis = m.crisisLevel;
			if (m.publisherTier < rep.publisherTier) rep = m;
		}
		clusterMap.set(clusterKey, {
			count: items.length,
			rep,
			engagement,
			readCount,
			maxCrisis
		});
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
/**
* Zero-dependency BigQuery REST v2 implementation of `AsyncMentionRepository`.
*
* Exclusively uses `gaip_sl_mentions` and `gaip_sl_digests` inside the configured dataset
* (default `marcom_social_listening`, location `asia-southeast1`) so it never collides
* with other plugins sharing the same GCP project.
*/
var BigQueryMentionRepository = class {
	projectId;
	datasetId;
	location;
	tokenProvider;
	fetchImpl;
	requestTimeoutMs;
	ensureTablesPromise = null;
	constructor(options) {
		this.projectId = assertSafeIdentifier$1(options.projectId, "projectId");
		this.datasetId = assertSafeIdentifier$1(options.datasetId ?? DEFAULT_BQ_DATASET, "datasetId");
		this.location = options.location?.trim() || DEFAULT_BQ_LOCATION;
		this.tokenProvider = options.tokenProvider;
		this.fetchImpl = options.fetchImpl ?? fetch;
		this.requestTimeoutMs = options.requestTimeoutMs ?? 15e3;
	}
	get mentionsTableFqn() {
		return `\`${this.projectId}.${this.datasetId}.${BQ_MENTIONS_TABLE}\``;
	}
	get digestsTableFqn() {
		return `\`${this.projectId}.${this.datasetId}.${BQ_DIGESTS_TABLE}\``;
	}
	/** Lightweight probe verifying dataset visibility and credentials. */
	async probe() {
		try {
			const url = `${BQ_API_BASE$1}/projects/${encodeURIComponent(this.projectId)}/datasets/${encodeURIComponent(this.datasetId)}`;
			const res = await this.authorizedFetch(url, { method: "GET" });
			if (!res.ok) {
				const body = await res.text().catch(() => "");
				return {
					ok: false,
					error: `BigQuery dataset probe failed (HTTP ${res.status}): ${body.slice(0, 200)}`
				};
			}
			return { ok: true };
		} catch (error) {
			return {
				ok: false,
				error: error instanceof Error ? error.message : String(error)
			};
		}
	}
	/** Idempotently creates `gaip_sl_mentions` and `gaip_sl_digests` once (ignoring HTTP 409). */
	async ensureTables() {
		if (!this.ensureTablesPromise) this.ensureTablesPromise = this.createTablesIfMissing().catch((err) => {
			this.ensureTablesPromise = null;
			throw err;
		});
		return this.ensureTablesPromise;
	}
	async createTablesIfMissing() {
		await this.createTableIdempotent(BQ_MENTIONS_TABLE, MENTIONS_TABLE_SCHEMA);
		await this.createTableIdempotent(BQ_DIGESTS_TABLE, DIGESTS_TABLE_SCHEMA);
	}
	async createTableIdempotent(tableId, schema) {
		const url = `${BQ_API_BASE$1}/projects/${encodeURIComponent(this.projectId)}/datasets/${encodeURIComponent(this.datasetId)}/tables`;
		const res = await this.authorizedFetch(url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				tableReference: {
					projectId: this.projectId,
					datasetId: this.datasetId,
					tableId
				},
				schema
			})
		});
		if (res.status === 409 || res.ok) return;
		const text = await res.text().catch(() => "");
		throw new Error(`BigQuery tables.insert(${tableId}) failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
	}
	async authorizedFetch(url, init) {
		const token = await this.tokenProvider.getAccessToken();
		if (!token) throw new Error("GCP access token unavailable for BigQuery request");
		const headers = new Headers(init.headers);
		headers.set("authorization", `Bearer ${token}`);
		return this.fetchImpl(url, {
			...init,
			headers,
			signal: init.signal ?? AbortSignal.timeout(this.requestTimeoutMs)
		});
	}
	async runQueryRaw(query, queryParameters = []) {
		await this.ensureTables();
		const url = `${BQ_API_BASE$1}/projects/${encodeURIComponent(this.projectId)}/queries`;
		const res = await this.authorizedFetch(url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				query,
				useLegacySql: false,
				location: this.location,
				parameterMode: "NAMED",
				queryParameters
			})
		});
		if (!res.ok) {
			const text = await res.text().catch(() => "");
			throw new Error(`BigQuery query failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
		}
		const payload = await res.json();
		if (payload.errors && payload.errors.length > 0) throw new Error(`BigQuery query error: ${payload.errors.map((e) => e.message).join("; ")}`);
		if (payload.jobComplete !== true) throw new Error(`BigQuery job chưa xác nhận hoàn tất (${payload.jobReference?.jobId ?? "không rõ job ID"}); giữ khóa quét để kiểm tra.`);
		return payload;
	}
	async runQuery(query, queryParameters = []) {
		return parseBqRows$1(await this.runQueryRaw(query, queryParameters));
	}
	async mergeMentions(records) {
		if (records.length === 0) return;
		const rowsJson = JSON.stringify(records.map((r) => mentionToBqJson(r.mention, r.updatedAt)));
		await this.runQuery(`MERGE ${this.mentionsTableFqn} AS T
       USING (
         SELECT
           COALESCE(JSON_VALUE(item, '$.id'), '') AS id,
           COALESCE(JSON_VALUE(item, '$.source'), '') AS source,
           COALESCE(JSON_VALUE(item, '$.channel_type'), '') AS channel_type,
           COALESCE(JSON_VALUE(item, '$.publisher'), '') AS publisher,
           COALESCE(SAFE_CAST(JSON_VALUE(item, '$.publisher_tier') AS INT64), 3) AS publisher_tier,
           COALESCE(JSON_VALUE(item, '$.url'), '') AS url,
           COALESCE(JSON_VALUE(item, '$.canonical_url'), '') AS canonical_url,
           COALESCE(JSON_VALUE(item, '$.title'), '') AS title,
           JSON_VALUE(item, '$.content') AS content,
           JSON_VALUE(item, '$.media_type') AS media_type,
           JSON_VALUE(item, '$.media_text') AS media_text,
           COALESCE(JSON_VALUE(item, '$.published_at'), '') AS published_at,
           COALESCE(JSON_VALUE(item, '$.published_date'), '') AS published_date,
           COALESCE(SAFE_CAST(JSON_VALUE(item, '$.date_uncertain') AS BOOL), FALSE) AS date_uncertain,
           COALESCE(JSON_VALUE(item, '$.collected_at'), '') AS collected_at,
           COALESCE(JSON_VALUE(item, '$.updated_at'), '') AS updated_at,
           SAFE_CAST(JSON_VALUE(item, '$.read_count') AS INT64) AS read_count,
           COALESCE(SAFE_CAST(JSON_VALUE(item, '$.engagement_total') AS INT64), 0) AS engagement_total,
           COALESCE(JSON_VALUE(item, '$.metric_source'), 'unavailable') AS metric_source,
           COALESCE(JSON_VALUE(item, '$.analysis_status'), 'pending') AS analysis_status,
           SAFE_CAST(JSON_VALUE(item, '$.is_relevant') AS BOOL) AS is_relevant,
           COALESCE(SAFE_CAST(JSON_VALUE(item, '$.is_old_recycled') AS BOOL), FALSE) AS is_old_recycled,
           JSON_VALUE(item, '$.sentiment') AS sentiment,
           COALESCE(SAFE_CAST(JSON_VALUE(item, '$.crisis_level') AS INT64), 0) AS crisis_level,
           JSON_VALUE(item, '$.topic') AS topic,
           JSON_VALUE(item, '$.event_cluster_id') AS event_cluster_id,
           JSON_VALUE(item, '$.summary') AS summary
         FROM UNNEST(JSON_EXTRACT_ARRAY(@rowsJson)) AS item
       ) AS S
       ON T.id = S.id
       WHEN MATCHED THEN UPDATE SET
         source = S.source,
         channel_type = S.channel_type,
         publisher = S.publisher,
         publisher_tier = S.publisher_tier,
         url = S.url,
         canonical_url = S.canonical_url,
         title = S.title,
         content = S.content,
         media_type = S.media_type,
         media_text = S.media_text,
         published_at = S.published_at,
         published_date = S.published_date,
         date_uncertain = S.date_uncertain,
         collected_at = S.collected_at,
         updated_at = S.updated_at,
         read_count = S.read_count,
         engagement_total = S.engagement_total,
         metric_source = S.metric_source,
         analysis_status = S.analysis_status,
         is_relevant = S.is_relevant,
         is_old_recycled = S.is_old_recycled,
         sentiment = S.sentiment,
         crisis_level = S.crisis_level,
         topic = S.topic,
         event_cluster_id = S.event_cluster_id,
         summary = S.summary
       WHEN NOT MATCHED THEN INSERT (
         id, source, channel_type, publisher, publisher_tier, url, canonical_url,
         title, content, media_type, media_text, published_at, published_date,
         date_uncertain, collected_at, updated_at, read_count, engagement_total,
         metric_source, analysis_status, is_relevant, is_old_recycled, sentiment,
         crisis_level, topic, event_cluster_id, summary
       ) VALUES (
         S.id, S.source, S.channel_type, S.publisher, S.publisher_tier, S.url, S.canonical_url,
         S.title, S.content, S.media_type, S.media_text, S.published_at, S.published_date,
         S.date_uncertain, S.collected_at, S.updated_at, S.read_count, S.engagement_total,
         S.metric_source, S.analysis_status, S.is_relevant, S.is_old_recycled, S.sentiment,
         S.crisis_level, S.topic, S.event_cluster_id, S.summary
       )`, [strParam$1("rowsJson", rowsJson)]);
	}
	latestMentionsCte() {
		return `
      WITH latest_mentions AS (
        SELECT *
        FROM ${this.mentionsTableFqn}
        QUALIFY ROW_NUMBER() OVER (PARTITION BY id ORDER BY updated_at DESC, collected_at DESC) = 1
      )
    `;
	}
	async upsertMany(mentions) {
		if (mentions.length === 0) return {
			inserted: 0,
			updated: 0,
			deduplicated: 0,
			pendingIds: []
		};
		const ids = [...new Set(mentions.map((m) => m.id))];
		const canonicalUrls = [...new Set(mentions.map((m) => m.canonicalUrl))];
		const existingRows = await this.runQuery(`${this.latestMentionsCte()}
       SELECT *
       FROM latest_mentions
       WHERE id IN UNNEST(@ids) OR canonical_url IN UNNEST(@canonicalUrls)`, [strArrayParam$1("ids", ids), strArrayParam$1("canonicalUrls", canonicalUrls)]);
		const existingById = /* @__PURE__ */ new Map();
		const existingByCanonical = /* @__PURE__ */ new Map();
		for (const row of existingRows) {
			const rec = rowToMention(row);
			existingById.set(rec.id, rec);
			existingByCanonical.set(rec.canonicalUrl, rec);
		}
		let inserted = 0;
		let updated = 0;
		let deduplicated = 0;
		const pendingIds = [];
		const pendingSet = /* @__PURE__ */ new Set();
		const toWrite = /* @__PURE__ */ new Map();
		const nowIso = (/* @__PURE__ */ new Date()).toISOString();
		for (let i = 0; i < mentions.length; i += 1) {
			const m = mentions[i];
			if (!m) continue;
			const existing = existingById.get(m.id) ?? existingByCanonical.get(m.canonicalUrl);
			if (existing) {
				const readCountIncreased = m.readCount !== null && (existing.readCount === null || m.readCount > existing.readCount);
				const mediaTextUpdated = m.mediaText.length > existing.mediaText.length;
				if (m.engagementTotal > existing.engagementTotal || readCountIncreased || mediaTextUpdated) {
					const merged = {
						...existing,
						engagementTotal: Math.max(existing.engagementTotal, m.engagementTotal),
						readCount: m.readCount === null ? existing.readCount : existing.readCount === null ? m.readCount : Math.max(existing.readCount, m.readCount),
						metricSource: m.metricSource !== "unavailable" ? m.metricSource : existing.metricSource,
						mediaText: mediaTextUpdated ? m.mediaText : existing.mediaText,
						collectedAt: m.collectedAt
					};
					existingById.set(merged.id, merged);
					existingByCanonical.set(merged.canonicalUrl, merged);
					toWrite.set(merged.id, merged);
					updated += 1;
				} else deduplicated += 1;
				if (existing.analysisStatus === "pending" && !pendingSet.has(existing.id)) {
					pendingSet.add(existing.id);
					pendingIds.push(existing.id);
				}
				continue;
			}
			existingById.set(m.id, m);
			existingByCanonical.set(m.canonicalUrl, m);
			toWrite.set(m.id, m);
			inserted += 1;
			if (m.analysisStatus === "pending" && !pendingSet.has(m.id)) {
				pendingSet.add(m.id);
				pendingIds.push(m.id);
			}
		}
		await this.mergeMentions([...toWrite.values()].map((mention) => ({
			mention,
			updatedAt: nowIso
		})));
		return {
			inserted,
			updated,
			deduplicated,
			pendingIds
		};
	}
	async getByIds(ids) {
		if (ids.length === 0) return [];
		return (await this.runQuery(`${this.latestMentionsCte()}
       SELECT *
       FROM latest_mentions
       WHERE id IN UNNEST(@ids)`, [strArrayParam$1("ids", [...new Set(ids)])])).map(rowToMention);
	}
	async deleteByIds(ids) {
		const cleanIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
		if (cleanIds.length === 0) return 0;
		const payload = await this.runQueryRaw(`DELETE FROM ${this.mentionsTableFqn}
       WHERE id IN UNNEST(@ids)`, [strArrayParam$1("ids", cleanIds)]);
		if (payload.numDmlAffectedRows !== void 0) return toNumber$1(payload.numDmlAffectedRows, 0);
		return cleanIds.length;
	}
	async updateMediaText(id, mediaText, contentIfEmpty) {
		const existing = (await this.getByIds([id]))[0];
		if (!existing) return false;
		const nextContent = existing.content.trim().length < 40 && contentIfEmpty && contentIfEmpty.length > existing.content.length ? contentIfEmpty : existing.content;
		const updated = {
			...existing,
			mediaText,
			content: nextContent
		};
		const nowIso = (/* @__PURE__ */ new Date()).toISOString();
		await this.mergeMentions([{
			mention: updated,
			updatedAt: nowIso
		}]);
		return true;
	}
	async saveAnalysis(items) {
		if (items.length === 0) return {
			updated: 0,
			highCrisisIds: []
		};
		const existingList = await this.getByIds(items.map((i) => i.id));
		const byId = new Map(existingList.map((m) => [m.id, m]));
		const toWrite = /* @__PURE__ */ new Map();
		const highCrisisIds = [];
		const nowIso = (/* @__PURE__ */ new Date()).toISOString();
		for (let i = 0; i < items.length; i += 1) {
			const item = items[i];
			if (!item) continue;
			const existing = byId.get(item.id);
			if (!existing) continue;
			const next = {
				...existing,
				analysisStatus: "analyzed",
				isRelevant: item.isRelevant,
				isOldRecycled: item.isOldRecycled,
				sentiment: item.sentiment,
				crisisLevel: item.crisisLevel,
				topic: item.topic,
				eventClusterId: item.eventClusterId ?? existing.eventClusterId,
				summary: item.summary
			};
			toWrite.set(next.id, next);
			if (item.isRelevant && !item.isOldRecycled && item.crisisLevel >= 2) highCrisisIds.push(item.id);
		}
		await this.mergeMentions([...toWrite.values()].map((mention) => ({
			mention,
			updatedAt: nowIso
		})));
		return {
			updated: toWrite.size,
			highCrisisIds
		};
	}
	async query(filter) {
		const conditions = [];
		const params = [];
		if (filter.dateFrom) {
			conditions.push("published_date >= @dateFrom");
			params.push(strParam$1("dateFrom", filter.dateFrom));
		}
		if (filter.dateTo) {
			conditions.push("published_date <= @dateTo");
			params.push(strParam$1("dateTo", filter.dateTo));
		}
		if (filter.channelType) {
			conditions.push("channel_type = @channelType");
			params.push(strParam$1("channelType", filter.channelType));
		}
		if (filter.sentiment) {
			conditions.push("sentiment = @sentiment");
			params.push(strParam$1("sentiment", filter.sentiment));
		}
		if (filter.minCrisisLevel !== void 0) {
			conditions.push("crisis_level >= @minCrisisLevel");
			params.push(intParam$1("minCrisisLevel", filter.minCrisisLevel));
		}
		if (filter.onlyRelevant === true) conditions.push("is_relevant = TRUE");
		if (filter.excludeOldRecycled === true) conditions.push("is_old_recycled = FALSE");
		if (filter.analysisStatus) {
			conditions.push("analysis_status = @analysisStatus");
			params.push(strParam$1("analysisStatus", filter.analysisStatus));
		}
		if (filter.topic) {
			conditions.push("STRPOS(LOWER(COALESCE(topic, '')), LOWER(@topic)) > 0");
			params.push(strParam$1("topic", filter.topic));
		}
		if (filter.search && filter.search.trim().length > 0) {
			const tokens = filter.search.trim().normalize("NFC").split(/\s+/).map((t) => t.replace(/["'*^()[\]{}:]/g, "").trim()).filter(Boolean);
			if (tokens.length === 0) return {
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
			const searchableExpr = "LOWER(CONCAT(title, ' | ', COALESCE(content, ''), ' | ', COALESCE(media_text, ''), ' | ', publisher, ' | ', COALESCE(topic, ''), ' | ', COALESCE(summary, '')))";
			if (tokens.length <= 2) {
				const pattern = `(?:^|[^\\p{L}\\p{N}])${tokens.map((t) => t.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")}(?:$|[^\\p{L}\\p{N}])`;
				conditions.push(`REGEXP_CONTAINS(${searchableExpr}, @searchPhrasePattern)`);
				params.push(strParam$1("searchPhrasePattern", pattern));
			} else tokens.forEach((token, idx) => {
				const paramName = `searchToken${idx}`;
				conditions.push(`STRPOS(${searchableExpr}, LOWER(@${paramName})) > 0`);
				params.push(strParam$1(paramName, token));
			});
		}
		const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
		const limit = Math.max(1, Math.min(5e3, filter.limit ?? 50));
		const statsRows = await this.runQuery(`${this.latestMentionsCte()}
       SELECT
         COUNT(*) AS total_matched,
         COUNTIF(sentiment = 'positive') AS positive,
         COUNTIF(sentiment = 'neutral') AS neutral,
         COUNTIF(sentiment = 'negative') AS negative,
         COUNTIF(analysis_status = 'pending') AS pending,
         COALESCE(MAX(crisis_level), 0) AS max_crisis_level
       FROM latest_mentions
       ${whereClause}`, params);
		const itemRows = await this.runQuery(`${this.latestMentionsCte()}
       SELECT *
       FROM latest_mentions
       ${whereClause}
       ORDER BY crisis_level DESC, published_at DESC
       LIMIT @limit`, [...params, intParam$1("limit", limit)]);
		const statsRow = statsRows[0] ?? {};
		return {
			items: itemRows.map(rowToMention),
			stats: {
				totalMatched: toNumber$1(statsRow.total_matched, 0),
				positive: toNumber$1(statsRow.positive, 0),
				neutral: toNumber$1(statsRow.neutral, 0),
				negative: toNumber$1(statsRow.negative, 0),
				pending: toNumber$1(statsRow.pending, 0),
				maxCrisisLevel: Math.max(0, Math.min(3, toNumber$1(statsRow.max_crisis_level, 0)))
			}
		};
	}
	async dailyPressReport(options) {
		const includeUnanalyzed = options.includeUnanalyzed === true;
		const conditions = [
			"published_date >= @dateFrom",
			"published_date <= @dateTo",
			"is_old_recycled = FALSE"
		];
		const params = [strParam$1("dateFrom", options.dateFrom), strParam$1("dateTo", options.dateTo)];
		if (includeUnanalyzed) conditions.push("(is_relevant = TRUE OR analysis_status = 'pending')");
		else conditions.push("is_relevant = TRUE");
		if (options.channelType === "press" || options.channelType === "social") {
			conditions.push("channel_type = @channelType");
			params.push(strParam$1("channelType", options.channelType));
		}
		return buildDailyPressReportFromMentions((await this.runQuery(`${this.latestMentionsCte()}
       SELECT *
       FROM latest_mentions
       WHERE ${conditions.join(" AND ")}
       ORDER BY crisis_level DESC, publisher_tier ASC, engagement_total DESC, published_at DESC`, params)).map(rowToMention), options);
	}
	async countByPublishedWindow(fromIso, toIso) {
		return toNumber$1((await this.runQuery(`${this.latestMentionsCte()}
       SELECT COUNT(*) AS cnt
       FROM latest_mentions
       WHERE published_at >= @fromIso AND published_at <= @toIso`, [strParam$1("fromIso", fromIso), strParam$1("toIso", toIso)]))[0]?.cnt, 0);
	}
	async healthSignals(fromIso, toIso, separateIds) {
		const payload = await this.runQueryRaw(`${this.latestMentionsCte()}
       SELECT
         IF(id IN UNNEST(@separateIds), id, NULL) AS separate_id,
         sentiment,
         crisis_level,
         COUNT(*) AS cnt
       FROM latest_mentions
       WHERE published_at >= @fromIso AND published_at <= @toIso
       GROUP BY separate_id, sentiment, crisis_level`, [
			strArrayParam$1("separateIds", separateIds),
			strParam$1("fromIso", fromIso),
			strParam$1("toIso", toIso)
		]);
		if (payload.jobComplete === false) throw new Error("BigQuery chưa trả xong số liệu điểm sức khỏe thương hiệu.");
		return parseBqRows$1(payload).map((row) => ({
			id: toNullableString$1(row.separate_id),
			sentiment: toNullableString$1(row.sentiment),
			crisisLevel: Math.max(0, Math.min(3, toNumber$1(row.crisis_level, 0))),
			count: toNumber$1(row.cnt, 0)
		}));
	}
	async findRecentForClustering(windowStartIso, limit = 200) {
		return (await this.runQuery(`${this.latestMentionsCte()}
       SELECT id, title, published_at, event_cluster_id, summary, content
       FROM latest_mentions
       WHERE published_at >= @windowStartIso
       ORDER BY published_at DESC
       LIMIT @limit`, [strParam$1("windowStartIso", windowStartIso), intParam$1("limit", limit)])).map((r) => ({
			id: toStringOrEmpty$1(r.id),
			title: toStringOrEmpty$1(r.title),
			publishedAt: toStringOrEmpty$1(r.published_at),
			eventClusterId: toNullableString$1(r.event_cluster_id),
			summary: toNullableString$1(r.summary),
			content: toNullableString$1(r.content)
		}));
	}
	/** Persists a leadership press digest into `gaip_sl_digests` via DML MERGE. */
	async saveDigest(digest) {
		await this.runQuery(`MERGE ${this.digestsTableFqn} AS T
       USING (
         SELECT
           @id AS id,
           @title AS title,
           @dateFrom AS date_from,
           @dateTo AS date_to,
           @generatedAt AS generated_at,
           @totalArticles AS total_articles,
           @markdown AS markdown,
           NULLIF(@html, '') AS html,
           @reportMetaJson AS report_meta_json
       ) AS S
       ON T.id = S.id
       WHEN MATCHED THEN UPDATE SET
         title = S.title,
         date_from = S.date_from,
         date_to = S.date_to,
         generated_at = S.generated_at,
         total_articles = S.total_articles,
         markdown = S.markdown,
         html = S.html,
         report_meta_json = S.report_meta_json
       WHEN NOT MATCHED THEN INSERT (
         id, title, date_from, date_to, generated_at, total_articles, markdown, html, report_meta_json
       ) VALUES (
         S.id, S.title, S.date_from, S.date_to, S.generated_at, S.total_articles, S.markdown, S.html, S.report_meta_json
       )`, [
			strParam$1("id", digest.id),
			strParam$1("title", digest.title),
			strParam$1("dateFrom", digest.dateFrom),
			strParam$1("dateTo", digest.dateTo),
			strParam$1("generatedAt", digest.generatedAt),
			intParam$1("totalArticles", digest.totalArticles),
			strParam$1("markdown", digest.markdown),
			strParam$1("html", digest.html ?? ""),
			strParam$1("reportMetaJson", JSON.stringify(digest.reportMeta ?? {}))
		]);
		return digest;
	}
	/** Lists stored digests from `gaip_sl_digests` ordered newest first. */
	async listDigests(limit = 50) {
		const safeLimit = Math.max(1, Math.min(200, limit));
		return (await this.runQuery(`WITH latest_digests AS (
         SELECT *
         FROM ${this.digestsTableFqn}
         QUALIFY ROW_NUMBER() OVER (PARTITION BY id ORDER BY generated_at DESC) = 1
       )
       SELECT *
       FROM latest_digests
       ORDER BY generated_at DESC
       LIMIT @limit`, [intParam$1("limit", safeLimit)])).map((row) => {
			let reportMeta = {};
			const rawMeta = toNullableString$1(row.report_meta_json);
			if (rawMeta) try {
				const parsed = JSON.parse(rawMeta);
				if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) reportMeta = parsed;
			} catch {
				reportMeta = {};
			}
			const html = toNullableString$1(row.html);
			return {
				id: toStringOrEmpty$1(row.id),
				title: toStringOrEmpty$1(row.title),
				dateFrom: toStringOrEmpty$1(row.date_from),
				dateTo: toStringOrEmpty$1(row.date_to),
				generatedAt: toStringOrEmpty$1(row.generated_at),
				totalArticles: toNumber$1(row.total_articles, 0),
				markdown: toStringOrEmpty$1(row.markdown),
				...html !== null ? { html } : {},
				reportMeta
			};
		});
	}
	close() {}
};

//#endregion
//#region src/storage/bigquery-workflow-store.ts
const BQ_API_BASE = "https://bigquery.googleapis.com/bigquery/v2";
const SAFE_BQ_IDENT_RE = /^[A-Za-z0-9_-]+$/;
const DEFAULT_CASES_CACHE_TTL_MS = 15e3;
const BQ_WORKFLOW_TABLES = {
	cases: "gaip_sl_cases",
	overrides: "gaip_sl_overrides",
	watchlists: "gaip_sl_watchlists",
	alerts: "gaip_sl_alerts",
	digests: BQ_DIGESTS_TABLE
};
const ID_PAYLOAD_TABLE_SCHEMA = { fields: [
	{
		name: "id",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "payload_json",
		type: "STRING",
		mode: "NULLABLE"
	},
	{
		name: "updated_at",
		type: "TIMESTAMP",
		mode: "NULLABLE"
	}
] };
const OVERRIDES_TABLE_SCHEMA = { fields: [
	{
		name: "mention_id",
		type: "STRING",
		mode: "REQUIRED"
	},
	{
		name: "payload_json",
		type: "STRING",
		mode: "NULLABLE"
	},
	{
		name: "updated_at",
		type: "TIMESTAMP",
		mode: "NULLABLE"
	}
] };
function assertSafeIdentifier(value, label) {
	const trimmed = value.trim();
	if (!SAFE_BQ_IDENT_RE.test(trimmed)) throw new Error(`Invalid BigQuery ${label}: "${value}"`);
	return trimmed;
}
function strParam(name$1, value) {
	return {
		name: name$1,
		parameterType: { type: "STRING" },
		parameterValue: { value }
	};
}
function intParam(name$1, value) {
	return {
		name: name$1,
		parameterType: { type: "INT64" },
		parameterValue: { value: String(Math.trunc(value)) }
	};
}
function strArrayParam(name$1, values) {
	return {
		name: name$1,
		parameterType: {
			type: "ARRAY",
			arrayType: { type: "STRING" }
		},
		parameterValue: { arrayValues: values.map((v) => ({ value: v })) }
	};
}
function parseBqRows(response) {
	const fields = response.schema?.fields ?? [];
	return (response.rows ?? []).map((row) => {
		const obj = {};
		for (let i = 0; i < fields.length; i += 1) {
			const field = fields[i];
			if (!field) continue;
			obj[field.name] = row.f[i]?.v ?? null;
		}
		return obj;
	});
}
function parseJsonPayload(raw) {
	if (typeof raw !== "string" || raw.length === 0) return void 0;
	try {
		return JSON.parse(raw);
	} catch {
		return;
	}
}
function toStringOrEmpty(v) {
	return v === null || v === void 0 ? "" : String(v);
}
function toNullableString(v) {
	return v === null || v === void 0 ? null : String(v);
}
function toNumber(v, fallback = 0) {
	if (v === null || v === void 0 || v === "") return fallback;
	const n = Number(v);
	return Number.isFinite(n) ? n : fallback;
}
/**
* Zero-dependency BigQuery REST v2 implementation of `WorkflowStateStore`.
*
* Used as a Cloud Run durable fallback when BigQuery is available but Cloud Firestore API
* is disabled or unprovisioned. Exclusively operates on `gaip_sl_*` tables inside the
* configured dataset (`marcom_social_listening`) using DML `MERGE`/`DELETE` with `NAMED`
* parameters and shares `gaip_sl_digests` with `BigQueryMentionRepository`.
*/
var BigQueryWorkflowStore = class {
	projectId;
	datasetId;
	location;
	tokenProvider;
	fetchImpl;
	requestTimeoutMs;
	casesCacheTtlMs;
	now;
	ensureTablesPromise = null;
	casesListCache = null;
	caseByIdCache = /* @__PURE__ */ new Map();
	constructor(options) {
		this.projectId = assertSafeIdentifier(options.projectId, "projectId");
		this.datasetId = assertSafeIdentifier(options.datasetId ?? DEFAULT_BQ_DATASET, "datasetId");
		this.location = options.location?.trim() || DEFAULT_BQ_LOCATION;
		this.tokenProvider = options.tokenProvider;
		this.fetchImpl = options.fetchImpl ?? fetch;
		this.requestTimeoutMs = options.requestTimeoutMs ?? 15e3;
		this.casesCacheTtlMs = Math.max(0, options.casesCacheTtlMs ?? DEFAULT_CASES_CACHE_TTL_MS);
		this.now = options.now ?? (() => Date.now());
	}
	tableFqn(table) {
		return `\`${this.projectId}.${this.datasetId}.${table}\``;
	}
	/** Idempotently creates all `gaip_sl_*` workflow tables once (guarded by a shared promise mutex). */
	async ensureTables() {
		if (!this.ensureTablesPromise) this.ensureTablesPromise = this.createTablesIfMissing().catch((err) => {
			this.ensureTablesPromise = null;
			throw err;
		});
		return this.ensureTablesPromise;
	}
	async createTablesIfMissing() {
		await this.createTableIdempotent(BQ_WORKFLOW_TABLES.cases, ID_PAYLOAD_TABLE_SCHEMA);
		await this.createTableIdempotent(BQ_WORKFLOW_TABLES.overrides, OVERRIDES_TABLE_SCHEMA);
		await this.createTableIdempotent(BQ_WORKFLOW_TABLES.watchlists, ID_PAYLOAD_TABLE_SCHEMA);
		await this.createTableIdempotent(BQ_WORKFLOW_TABLES.alerts, ID_PAYLOAD_TABLE_SCHEMA);
		await this.createTableIdempotent(BQ_WORKFLOW_TABLES.digests, DIGESTS_TABLE_SCHEMA);
	}
	async createTableIdempotent(tableId, schema) {
		const url = `${BQ_API_BASE}/projects/${encodeURIComponent(this.projectId)}/datasets/${encodeURIComponent(this.datasetId)}/tables`;
		const res = await this.authorizedFetch(url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				tableReference: {
					projectId: this.projectId,
					datasetId: this.datasetId,
					tableId
				},
				schema
			})
		});
		if (res.status === 409 || res.ok) return;
		const text = await res.text().catch(() => "");
		throw new Error(`BigQuery tables.insert(${tableId}) failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
	}
	async authorizedFetch(url, init) {
		const token = await this.tokenProvider.getAccessToken();
		if (!token) throw new Error("GCP access token unavailable for BigQuery workflow request");
		const headers = new Headers(init.headers);
		headers.set("authorization", `Bearer ${token}`);
		return this.fetchImpl(url, {
			...init,
			headers,
			signal: init.signal ?? AbortSignal.timeout(this.requestTimeoutMs)
		});
	}
	async runQuery(query, queryParameters = []) {
		await this.ensureTables();
		const url = `${BQ_API_BASE}/projects/${encodeURIComponent(this.projectId)}/queries`;
		const res = await this.authorizedFetch(url, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				query,
				useLegacySql: false,
				location: this.location,
				parameterMode: "NAMED",
				queryParameters
			})
		});
		if (!res.ok) {
			const text = await res.text().catch(() => "");
			throw new Error(`BigQuery workflow query failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
		}
		const payload = await res.json();
		if (payload.errors && payload.errors.length > 0) throw new Error(`BigQuery workflow query error: ${payload.errors.map((e) => e.message).join("; ")}`);
		if (payload.jobComplete !== true) throw new Error(`BigQuery job chưa xác nhận hoàn tất (${payload.jobReference?.jobId ?? "không rõ job ID"}); giữ khóa quét để kiểm tra.`);
		return parseBqRows(payload);
	}
	async mergeById(table, id, payloadJson) {
		await this.runQuery(`MERGE ${this.tableFqn(table)} AS T
       USING (
         SELECT @id AS id, @payloadJson AS payload_json, CURRENT_TIMESTAMP() AS updated_at
       ) AS S
       ON T.id = S.id
       WHEN MATCHED THEN UPDATE SET
         payload_json = S.payload_json,
         updated_at = S.updated_at
       WHEN NOT MATCHED THEN INSERT (id, payload_json, updated_at)
       VALUES (S.id, S.payload_json, S.updated_at)`, [strParam("id", id), strParam("payloadJson", payloadJson)]);
	}
	async selectPayloadById(table, id) {
		return parseJsonPayload((await this.runQuery(`SELECT payload_json
       FROM ${this.tableFqn(table)}
       WHERE id = @id
       LIMIT 1`, [strParam("id", id)]))[0]?.payload_json);
	}
	async deleteById(table, id) {
		if (await this.selectPayloadById(table, id) === void 0) return false;
		await this.runQuery(`DELETE FROM ${this.tableFqn(table)}
       WHERE id = @id`, [strParam("id", id)]);
		return true;
	}
	filterAndSortCases(items, filter) {
		const out = [];
		for (const c of items) {
			if (filter?.status && c.status !== filter.status) continue;
			if (filter?.minSeverity !== void 0 && c.severity < filter.minSeverity) continue;
			out.push(c);
		}
		return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	}
	async listCases(filter) {
		const now = this.now();
		if (this.casesCacheTtlMs > 0 && this.casesListCache && now < this.casesListCache.expiresAt) return this.filterAndSortCases(this.casesListCache.items.values(), filter);
		const rows = await this.runQuery(`SELECT payload_json
       FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.cases)}
       ORDER BY updated_at DESC`);
		const items = /* @__PURE__ */ new Map();
		for (const row of rows) {
			const raw = parseJsonPayload(row.payload_json);
			const parsed = incidentCaseSchema.safeParse(raw);
			if (!parsed.success) continue;
			items.set(parsed.data.id, parsed.data);
		}
		if (this.casesCacheTtlMs > 0) {
			const expiresAt = this.now() + this.casesCacheTtlMs;
			this.casesListCache = {
				items,
				expiresAt
			};
			this.caseByIdCache.clear();
			for (const [id, c] of items.entries()) this.caseByIdCache.set(id, {
				value: c,
				expiresAt
			});
		}
		return this.filterAndSortCases(items.values(), filter);
	}
	async getCase(id) {
		if (this.casesCacheTtlMs > 0) {
			const now = this.now();
			if (this.casesListCache && now < this.casesListCache.expiresAt) return this.casesListCache.items.get(id);
			const cached = this.caseByIdCache.get(id);
			if (cached) {
				if (now < cached.expiresAt) return cached.value;
				this.caseByIdCache.delete(id);
			}
		}
		const raw = await this.selectPayloadById(BQ_WORKFLOW_TABLES.cases, id);
		if (raw === void 0) return void 0;
		const parsed = incidentCaseSchema.safeParse(raw);
		if (!parsed.success) return void 0;
		if (this.casesCacheTtlMs > 0) this.caseByIdCache.set(id, {
			value: parsed.data,
			expiresAt: this.now() + this.casesCacheTtlMs
		});
		return parsed.data;
	}
	async upsertCase(record) {
		const parsed = incidentCaseSchema.parse(record);
		await this.mergeById(BQ_WORKFLOW_TABLES.cases, parsed.id, JSON.stringify(parsed));
		if (this.casesCacheTtlMs > 0) {
			const now = this.now();
			const expiresAt = now + this.casesCacheTtlMs;
			this.caseByIdCache.set(parsed.id, {
				value: parsed,
				expiresAt
			});
			if (this.casesListCache && now < this.casesListCache.expiresAt) {
				this.casesListCache.items.set(parsed.id, parsed);
				this.casesListCache.expiresAt = expiresAt;
			}
		}
		return parsed;
	}
	async deleteCase(id) {
		const deleted = await this.deleteById(BQ_WORKFLOW_TABLES.cases, id);
		this.caseByIdCache.delete(id);
		if (this.casesListCache) this.casesListCache.items.delete(id);
		return deleted;
	}
	async getOverride(mentionId) {
		const raw = parseJsonPayload((await this.runQuery(`SELECT payload_json
       FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.overrides)}
       WHERE mention_id = @mentionId
       LIMIT 1`, [strParam("mentionId", mentionId)]))[0]?.payload_json);
		if (raw === void 0) return void 0;
		const parsed = labelOverrideSchema.safeParse(raw);
		return parsed.success ? parsed.data : void 0;
	}
	async listOverrides(mentionIds) {
		const rows = mentionIds !== void 0 && mentionIds.length > 0 ? await this.runQuery(`SELECT payload_json
           FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.overrides)}
           WHERE mention_id IN UNNEST(@mentionIds)
           ORDER BY updated_at DESC`, [strArrayParam("mentionIds", [...new Set(mentionIds)])]) : await this.runQuery(`SELECT payload_json
           FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.overrides)}
           ORDER BY updated_at DESC`);
		const overrides = [];
		for (const row of rows) {
			const raw = parseJsonPayload(row.payload_json);
			const parsed = labelOverrideSchema.safeParse(raw);
			if (parsed.success) overrides.push(parsed.data);
		}
		return overrides.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	}
	async upsertOverride(override) {
		const parsed = labelOverrideSchema.parse(override);
		await this.runQuery(`MERGE ${this.tableFqn(BQ_WORKFLOW_TABLES.overrides)} AS T
       USING (
         SELECT @mentionId AS mention_id, @payloadJson AS payload_json, CURRENT_TIMESTAMP() AS updated_at
       ) AS S
       ON T.mention_id = S.mention_id
       WHEN MATCHED THEN UPDATE SET
         payload_json = S.payload_json,
         updated_at = S.updated_at
       WHEN NOT MATCHED THEN INSERT (mention_id, payload_json, updated_at)
       VALUES (S.mention_id, S.payload_json, S.updated_at)`, [strParam("mentionId", parsed.mentionId), strParam("payloadJson", JSON.stringify(parsed))]);
		return parsed;
	}
	async deleteOverrides(mentionIds) {
		const cleanIds = [...new Set(mentionIds.map((id) => id.trim()).filter(Boolean))];
		if (cleanIds.length === 0) return 0;
		await this.runQuery(`DELETE FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.overrides)}
       WHERE mention_id IN UNNEST(@mentionIds)`, [strArrayParam("mentionIds", cleanIds)]);
		return cleanIds.length;
	}
	async listDigests(limit = 50) {
		const safeLimit = Math.max(1, Math.min(200, limit));
		const rows = await this.runQuery(`WITH latest_digests AS (
         SELECT *
         FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.digests)}
         QUALIFY ROW_NUMBER() OVER (PARTITION BY id ORDER BY generated_at DESC) = 1
       )
       SELECT *
       FROM latest_digests
       ORDER BY generated_at DESC
       LIMIT @limit`, [intParam("limit", safeLimit)]);
		const digests = [];
		for (const row of rows) {
			let reportMeta = {};
			const rawMeta = toNullableString(row.report_meta_json);
			if (rawMeta) try {
				const parsedMeta = JSON.parse(rawMeta);
				if (parsedMeta && typeof parsedMeta === "object" && !Array.isArray(parsedMeta)) reportMeta = parsedMeta;
			} catch {
				reportMeta = {};
			}
			const html = toNullableString(row.html);
			const candidate = {
				id: toStringOrEmpty(row.id),
				title: toStringOrEmpty(row.title),
				dateFrom: toStringOrEmpty(row.date_from),
				dateTo: toStringOrEmpty(row.date_to),
				generatedAt: toStringOrEmpty(row.generated_at),
				totalArticles: toNumber(row.total_articles, 0),
				markdown: toStringOrEmpty(row.markdown),
				...html !== null ? { html } : {},
				reportMeta
			};
			const parsed = pressDigestRecordSchema.safeParse(candidate);
			if (parsed.success) digests.push(parsed.data);
		}
		return digests;
	}
	async saveDigest(digest) {
		const parsed = pressDigestRecordSchema.parse(digest);
		await this.runQuery(`MERGE ${this.tableFqn(BQ_WORKFLOW_TABLES.digests)} AS T
       USING (
         SELECT
           @id AS id,
           @title AS title,
           @dateFrom AS date_from,
           @dateTo AS date_to,
           @generatedAt AS generated_at,
           @totalArticles AS total_articles,
           @markdown AS markdown,
           NULLIF(@html, '') AS html,
           @reportMetaJson AS report_meta_json
       ) AS S
       ON T.id = S.id
       WHEN MATCHED THEN UPDATE SET
         title = S.title,
         date_from = S.date_from,
         date_to = S.date_to,
         generated_at = S.generated_at,
         total_articles = S.total_articles,
         markdown = S.markdown,
         html = S.html,
         report_meta_json = S.report_meta_json
       WHEN NOT MATCHED THEN INSERT (
         id, title, date_from, date_to, generated_at, total_articles, markdown, html, report_meta_json
       ) VALUES (
         S.id, S.title, S.date_from, S.date_to, S.generated_at, S.total_articles, S.markdown, S.html, S.report_meta_json
       )`, [
			strParam("id", parsed.id),
			strParam("title", parsed.title),
			strParam("dateFrom", parsed.dateFrom),
			strParam("dateTo", parsed.dateTo),
			strParam("generatedAt", parsed.generatedAt),
			intParam("totalArticles", parsed.totalArticles),
			strParam("markdown", parsed.markdown),
			strParam("html", parsed.html ?? ""),
			strParam("reportMetaJson", JSON.stringify(parsed.reportMeta ?? {}))
		]);
		return parsed;
	}
	async listWatchlists() {
		const rows = await this.runQuery(`SELECT payload_json
       FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.watchlists)}
       ORDER BY updated_at DESC`);
		const items = [];
		for (const row of rows) {
			const raw = parseJsonPayload(row.payload_json);
			const parsed = watchlistRecordSchema.safeParse(raw);
			if (parsed.success) items.push(parsed.data);
		}
		return items;
	}
	async getWatchlist(id) {
		const raw = await this.selectPayloadById(BQ_WORKFLOW_TABLES.watchlists, id);
		if (raw === void 0) return void 0;
		const parsed = watchlistRecordSchema.safeParse(raw);
		return parsed.success ? parsed.data : void 0;
	}
	async upsertWatchlist(record) {
		const parsed = watchlistRecordSchema.parse(record);
		await this.mergeById(BQ_WORKFLOW_TABLES.watchlists, parsed.id, JSON.stringify(parsed));
		return parsed;
	}
	async deleteWatchlist(id) {
		return this.deleteById(BQ_WORKFLOW_TABLES.watchlists, id);
	}
	async listAlerts() {
		const rows = await this.runQuery(`SELECT payload_json
       FROM ${this.tableFqn(BQ_WORKFLOW_TABLES.alerts)}
       ORDER BY updated_at DESC`);
		const alerts = [];
		for (const row of rows) {
			const raw = parseJsonPayload(row.payload_json);
			const parsed = alertHistoryRecordSchema.safeParse(raw);
			if (parsed.success) alerts.push(parsed.data);
		}
		return alerts.sort((a, b) => b.sentAt.localeCompare(a.sentAt));
	}
	async listUnreadAlerts() {
		return (await this.listAlerts()).filter((a) => !a.readAt);
	}
	async findAlertByDedupKey(dedupKey) {
		return (await this.listAlerts()).find((a) => a.dedupKey === dedupKey);
	}
	async recordAlert(alert) {
		const parsed = alertHistoryRecordSchema.parse(alert);
		await this.mergeById(BQ_WORKFLOW_TABLES.alerts, parsed.alertId, JSON.stringify(parsed));
		return parsed;
	}
	async markAlertRead(alertId) {
		const raw = await this.selectPayloadById(BQ_WORKFLOW_TABLES.alerts, alertId);
		if (raw === void 0) return false;
		const parsed = alertHistoryRecordSchema.safeParse(raw);
		if (!parsed.success) return false;
		const updated = {
			...parsed.data,
			readAt: parsed.data.readAt ?? (/* @__PURE__ */ new Date()).toISOString()
		};
		await this.mergeById(BQ_WORKFLOW_TABLES.alerts, alertId, JSON.stringify(updated));
		return true;
	}
	close() {
		this.casesListCache = null;
		this.caseByIdCache.clear();
	}
};

//#endregion
//#region src/storage/firestore-store.ts
const FIRESTORE_API_BASE = "https://firestore.googleapis.com/v1";
const FIRESTORE_COLLECTIONS = {
	cases: "gaip_sl_cases",
	overrides: "gaip_sl_overrides",
	watchlists: "gaip_sl_watchlists",
	alerts: "gaip_sl_alerts",
	digests: "gaip_sl_digests"
};
/** Encodes a plain JS value into a Firestore REST v1 `Value` object. */
function encodeFirestoreValue(value) {
	if (value === null || value === void 0) return { nullValue: null };
	if (typeof value === "boolean") return { booleanValue: value };
	if (typeof value === "number") {
		if (!Number.isFinite(value)) return { nullValue: null };
		if (Number.isInteger(value) && Number.isSafeInteger(value)) return { integerValue: String(value) };
		return { doubleValue: value };
	}
	if (typeof value === "string") return { stringValue: value };
	if (Array.isArray(value)) return { arrayValue: { values: value.map((item) => encodeFirestoreValue(item)) } };
	if (typeof value === "object") {
		const fields = {};
		for (const [k, v] of Object.entries(value)) {
			if (v === void 0) continue;
			fields[k] = encodeFirestoreValue(v);
		}
		return { mapValue: { fields } };
	}
	return { stringValue: String(value) };
}
/** Decodes a Firestore REST v1 `Value` object back into a plain JS value. */
function decodeFirestoreValue(value) {
	if (!value || typeof value !== "object") return null;
	if ("nullValue" in value) return null;
	if ("booleanValue" in value) return Boolean(value.booleanValue);
	if ("integerValue" in value) {
		const n = Number(value.integerValue);
		return Number.isFinite(n) ? n : 0;
	}
	if ("doubleValue" in value) return Number(value.doubleValue);
	if ("stringValue" in value) return String(value.stringValue);
	if ("timestampValue" in value) return String(value.timestampValue);
	if ("arrayValue" in value) return (value.arrayValue?.values ?? []).map((item) => decodeFirestoreValue(item));
	if ("mapValue" in value) return decodeFirestoreFields(value.mapValue?.fields);
	return null;
}
/** Encodes a plain record into Firestore REST v1 document `fields`. */
function encodeFirestoreFields(record) {
	const fields = {};
	for (const [key, value] of Object.entries(record)) {
		if (value === void 0) continue;
		fields[key] = encodeFirestoreValue(value);
	}
	return fields;
}
/** Decodes Firestore REST v1 document `fields` into a plain JS object. */
function decodeFirestoreFields(fields) {
	const out = {};
	if (!fields) return out;
	for (const [key, value] of Object.entries(fields)) out[key] = decodeFirestoreValue(value);
	return out;
}
/**
* Zero-dependency Firestore REST v1 implementation of `WorkflowStateStore`.
*
* Exclusively operates on `gaip_sl_*` collections (`gaip_sl_cases`, `gaip_sl_overrides`,
* `gaip_sl_watchlists`, `gaip_sl_alerts`, `gaip_sl_digests`).
*/
var FirestoreWorkflowStore = class {
	projectId;
	databaseId;
	tokenProvider;
	fetchImpl;
	requestTimeoutMs;
	constructor(options) {
		this.projectId = options.projectId.trim();
		this.databaseId = options.databaseId?.trim() || "(default)";
		this.tokenProvider = options.tokenProvider;
		this.fetchImpl = options.fetchImpl ?? fetch;
		this.requestTimeoutMs = options.requestTimeoutMs ?? 1e4;
	}
	get documentsBaseUrl() {
		return `${FIRESTORE_API_BASE}/projects/${encodeURIComponent(this.projectId)}/databases/${encodeURIComponent(this.databaseId)}/documents`;
	}
	docUrl(collection, docId) {
		return `${this.documentsBaseUrl}/${collection}/${encodeURIComponent(docId)}`;
	}
	collectionUrl(collection) {
		return `${this.documentsBaseUrl}/${collection}`;
	}
	/** Lightweight probe verifying Firestore REST v1 reachability and IAM permissions. */
	async probe() {
		try {
			const res = await this.authorizedFetch(`${this.collectionUrl(FIRESTORE_COLLECTIONS.watchlists)}?pageSize=1`, { method: "GET" });
			if (!res.ok) {
				const text = await res.text().catch(() => "");
				return {
					ok: false,
					error: `Firestore probe failed (HTTP ${res.status}): ${text.slice(0, 200)}`
				};
			}
			return { ok: true };
		} catch (error) {
			return {
				ok: false,
				error: error instanceof Error ? error.message : String(error)
			};
		}
	}
	async authorizedFetch(url, init) {
		const token = await this.tokenProvider.getAccessToken();
		if (!token) throw new Error("GCP access token unavailable for Firestore request");
		const headers = new Headers(init.headers);
		headers.set("authorization", `Bearer ${token}`);
		return this.fetchImpl(url, {
			...init,
			headers,
			signal: init.signal ?? AbortSignal.timeout(this.requestTimeoutMs)
		});
	}
	async getDocument(collection, docId) {
		const res = await this.authorizedFetch(this.docUrl(collection, docId), { method: "GET" });
		if (res.status === 404) return void 0;
		if (!res.ok) {
			const text = await res.text().catch(() => "");
			throw new Error(`Firestore GET ${collection}/${docId} failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
		}
		return decodeFirestoreFields((await res.json()).fields);
	}
	async putDocument(collection, docId, data) {
		const res = await this.authorizedFetch(this.docUrl(collection, docId), {
			method: "PATCH",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ fields: encodeFirestoreFields(data) })
		});
		if (!res.ok) {
			const text = await res.text().catch(() => "");
			throw new Error(`Firestore PATCH ${collection}/${docId} failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
		}
	}
	async deleteDocument(collection, docId) {
		if (!await this.getDocument(collection, docId)) return false;
		const res = await this.authorizedFetch(this.docUrl(collection, docId), { method: "DELETE" });
		if (res.status === 404) return false;
		if (!res.ok) {
			const text = await res.text().catch(() => "");
			throw new Error(`Firestore DELETE ${collection}/${docId} failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
		}
		return true;
	}
	async listCollection(collection, maxPages = 20) {
		const results = [];
		let pageToken;
		for (let page = 0; page < maxPages; page += 1) {
			const query = new URLSearchParams({ pageSize: "200" });
			if (pageToken) query.set("pageToken", pageToken);
			const res = await this.authorizedFetch(`${this.collectionUrl(collection)}?${query.toString()}`, { method: "GET" });
			if (res.status === 404) break;
			if (!res.ok) {
				const text = await res.text().catch(() => "");
				throw new Error(`Firestore LIST ${collection} failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
			}
			const payload = await res.json();
			for (const doc of payload.documents ?? []) results.push(decodeFirestoreFields(doc.fields));
			if (!payload.nextPageToken) break;
			pageToken = payload.nextPageToken;
		}
		return results;
	}
	async listCases(filter) {
		const docs = await this.listCollection(FIRESTORE_COLLECTIONS.cases);
		const cases = [];
		for (const raw of docs) {
			const parsed = incidentCaseSchema.safeParse(raw);
			if (!parsed.success) continue;
			const c = parsed.data;
			if (filter?.status && c.status !== filter.status) continue;
			if (filter?.minSeverity !== void 0 && c.severity < filter.minSeverity) continue;
			cases.push(c);
		}
		return cases.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	}
	async getCase(id) {
		const raw = await this.getDocument(FIRESTORE_COLLECTIONS.cases, id);
		if (!raw) return void 0;
		const parsed = incidentCaseSchema.safeParse(raw);
		return parsed.success ? parsed.data : void 0;
	}
	async upsertCase(record) {
		const parsed = incidentCaseSchema.parse(record);
		await this.putDocument(FIRESTORE_COLLECTIONS.cases, parsed.id, parsed);
		return parsed;
	}
	async deleteCase(id) {
		return this.deleteDocument(FIRESTORE_COLLECTIONS.cases, id);
	}
	async getOverride(mentionId) {
		const raw = await this.getDocument(FIRESTORE_COLLECTIONS.overrides, mentionId);
		if (!raw) return void 0;
		const parsed = labelOverrideSchema.safeParse(raw);
		return parsed.success ? parsed.data : void 0;
	}
	async listOverrides(mentionIds) {
		const docs = await this.listCollection(FIRESTORE_COLLECTIONS.overrides);
		const idFilter = mentionIds && mentionIds.length > 0 ? new Set(mentionIds) : null;
		const overrides = [];
		for (const raw of docs) {
			const parsed = labelOverrideSchema.safeParse(raw);
			if (!parsed.success) continue;
			if (idFilter && !idFilter.has(parsed.data.mentionId)) continue;
			overrides.push(parsed.data);
		}
		return overrides.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	}
	async upsertOverride(override) {
		const parsed = labelOverrideSchema.parse(override);
		await this.putDocument(FIRESTORE_COLLECTIONS.overrides, parsed.mentionId, parsed);
		return parsed;
	}
	async deleteOverrides(mentionIds) {
		const cleanIds = [...new Set(mentionIds.map((id) => id.trim()).filter(Boolean))];
		if (cleanIds.length === 0) return 0;
		let deleted = 0;
		for (const id of cleanIds) if (await this.deleteDocument(FIRESTORE_COLLECTIONS.overrides, id)) deleted += 1;
		return deleted;
	}
	async listDigests(limit = 50) {
		const docs = await this.listCollection(FIRESTORE_COLLECTIONS.digests);
		const digests = [];
		for (const raw of docs) {
			const parsed = pressDigestRecordSchema.safeParse(raw);
			if (parsed.success) digests.push(parsed.data);
		}
		return digests.sort((a, b) => b.generatedAt.localeCompare(a.generatedAt)).slice(0, Math.max(1, limit));
	}
	async saveDigest(digest) {
		const parsed = pressDigestRecordSchema.parse(digest);
		await this.putDocument(FIRESTORE_COLLECTIONS.digests, parsed.id, parsed);
		return parsed;
	}
	async listWatchlists() {
		const docs = await this.listCollection(FIRESTORE_COLLECTIONS.watchlists);
		const items = [];
		for (const raw of docs) {
			const parsed = watchlistRecordSchema.safeParse(raw);
			if (parsed.success) items.push(parsed.data);
		}
		return items;
	}
	async getWatchlist(id) {
		const raw = await this.getDocument(FIRESTORE_COLLECTIONS.watchlists, id);
		if (!raw) return void 0;
		const parsed = watchlistRecordSchema.safeParse(raw);
		return parsed.success ? parsed.data : void 0;
	}
	async upsertWatchlist(record) {
		const parsed = watchlistRecordSchema.parse(record);
		await this.putDocument(FIRESTORE_COLLECTIONS.watchlists, parsed.id, parsed);
		return parsed;
	}
	async deleteWatchlist(id) {
		return this.deleteDocument(FIRESTORE_COLLECTIONS.watchlists, id);
	}
	async listAlerts() {
		const docs = await this.listCollection(FIRESTORE_COLLECTIONS.alerts);
		const alerts = [];
		for (const raw of docs) {
			const parsed = alertHistoryRecordSchema.safeParse(raw);
			if (parsed.success) alerts.push(parsed.data);
		}
		return alerts.sort((a, b) => b.sentAt.localeCompare(a.sentAt));
	}
	async listUnreadAlerts() {
		return (await this.listAlerts()).filter((a) => !a.readAt);
	}
	async findAlertByDedupKey(dedupKey) {
		return (await this.listAlerts()).find((a) => a.dedupKey === dedupKey);
	}
	async recordAlert(alert) {
		const parsed = alertHistoryRecordSchema.parse(alert);
		await this.putDocument(FIRESTORE_COLLECTIONS.alerts, parsed.alertId, parsed);
		return parsed;
	}
	async markAlertRead(alertId) {
		const raw = await this.getDocument(FIRESTORE_COLLECTIONS.alerts, alertId);
		if (!raw) return false;
		const parsed = alertHistoryRecordSchema.safeParse(raw);
		if (!parsed.success) return false;
		const updated = {
			...parsed.data,
			readAt: parsed.data.readAt ?? (/* @__PURE__ */ new Date()).toISOString()
		};
		await this.putDocument(FIRESTORE_COLLECTIONS.alerts, alertId, updated);
		return true;
	}
	close() {}
};

//#endregion
//#region src/storage/gcp-auth.ts
const execFileAsync = promisify(execFile);
const METADATA_TOKEN_URL = "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";
const METADATA_PROJECT_URL = "http://metadata.google.internal/computeMetadata/v1/project/project-id";
const DEFAULT_METADATA_TIMEOUT_MS = 2500;
const DEFAULT_PROJECT_TIMEOUT_MS = 1500;
const DEFAULT_GCLOUD_TIMEOUT_MS = 2500;
const TOKEN_EXPIRY_BUFFER_MS = 6e4;
const GCLOUD_TOKEN_CACHE_TTL_MS = 5 * 6e4;
async function defaultGcloudRunner(args, timeoutMs) {
	try {
		const { stdout } = await execFileAsync("gcloud", [...args], {
			timeout: timeoutMs,
			windowsHide: true,
			maxBuffer: 64 * 1024
		});
		const trimmed = stdout.trim();
		return trimmed.length > 0 ? trimmed : null;
	} catch {
		return null;
	}
}
/**
* Zero-dependency GCP OAuth2 access token provider.
*
* Resolution order:
* 1. Explicit `staticToken` option or `GCP_ACCESS_TOKEN` env var.
* 2. Cloud Run / GCE Metadata Server (`Metadata-Flavor: Google`, cached with 60s expiry buffer).
* 3. Local `gcloud` CLI ADC / user token fallback.
* 4. Returns `null` cleanly when offline or unauthenticated without throwing.
*/
var AccessTokenProvider = class {
	staticToken;
	env;
	fetchImpl;
	metadataTokenUrl;
	metadataTimeoutMs;
	allowGcloudFallback;
	gcloudTimeoutMs;
	execGcloud;
	now;
	cached = null;
	inflight = null;
	constructor(options = {}) {
		this.staticToken = options.staticToken;
		this.env = options.env ?? process.env;
		this.fetchImpl = options.fetchImpl ?? fetch;
		this.metadataTokenUrl = options.metadataTokenUrl ?? METADATA_TOKEN_URL;
		this.metadataTimeoutMs = options.metadataTimeoutMs ?? DEFAULT_METADATA_TIMEOUT_MS;
		this.allowGcloudFallback = options.allowGcloudFallback ?? true;
		this.gcloudTimeoutMs = options.gcloudTimeoutMs ?? DEFAULT_GCLOUD_TIMEOUT_MS;
		this.execGcloud = options.execGcloud ?? defaultGcloudRunner;
		this.now = options.now ?? (() => Date.now());
	}
	/** Clears any cached token so the next call re-fetches credentials. */
	invalidate() {
		this.cached = null;
	}
	/** Returns a valid GCP OAuth2 Bearer token, or `null` if unavailable. */
	async getAccessToken() {
		const direct = (this.staticToken ?? this.env.GCP_ACCESS_TOKEN)?.trim();
		if (direct) return direct;
		const currentMs = this.now();
		if (this.cached && currentMs < this.cached.expiresAtMs) return this.cached.token;
		if (this.inflight) return this.inflight;
		const pending = this.resolveFreshToken().finally(() => {
			if (this.inflight === pending) this.inflight = null;
		});
		this.inflight = pending;
		return pending;
	}
	async resolveFreshToken() {
		const fromMetadata = await this.fetchMetadataToken();
		if (fromMetadata) {
			this.cached = fromMetadata;
			return fromMetadata.token;
		}
		if (this.allowGcloudFallback) {
			const fromGcloud = await this.fetchGcloudToken();
			if (fromGcloud) {
				this.cached = fromGcloud;
				return fromGcloud.token;
			}
		}
		return null;
	}
	async fetchMetadataToken() {
		try {
			const res = await this.fetchImpl(this.metadataTokenUrl, {
				method: "GET",
				headers: { "Metadata-Flavor": "Google" },
				signal: AbortSignal.timeout(this.metadataTimeoutMs)
			});
			if (!res.ok) return null;
			const payload = await res.json();
			if (typeof payload.access_token !== "string" || payload.access_token.trim().length === 0) return null;
			const expiresInSec = typeof payload.expires_in === "number" && Number.isFinite(payload.expires_in) && payload.expires_in > 0 ? payload.expires_in : 300;
			const ttlMs = Math.max(0, expiresInSec * 1e3 - TOKEN_EXPIRY_BUFFER_MS);
			return {
				token: payload.access_token.trim(),
				expiresAtMs: this.now() + ttlMs
			};
		} catch {
			return null;
		}
	}
	async fetchGcloudToken() {
		const adcToken = await this.execGcloud([
			"auth",
			"application-default",
			"print-access-token"
		], this.gcloudTimeoutMs);
		if (adcToken) return {
			token: adcToken,
			expiresAtMs: this.now() + GCLOUD_TOKEN_CACHE_TTL_MS
		};
		const userToken = await this.execGcloud(["auth", "print-access-token"], this.gcloudTimeoutMs);
		if (userToken) return {
			token: userToken,
			expiresAtMs: this.now() + GCLOUD_TOKEN_CACHE_TTL_MS
		};
		return null;
	}
};
/**
* Resolves the active GCP project ID from explicit config, environment variables
* (`GOOGLE_CLOUD_PROJECT` / `GCLOUD_PROJECT`), or the GCE/Cloud Run Metadata Server.
* Returns `null` cleanly if none are available.
*/
async function resolveGcpProjectId(configProjectId, options = {}) {
	const env = options.env ?? process.env;
	const fromConfigOrEnv = configProjectId?.trim() || env.GOOGLE_CLOUD_PROJECT?.trim() || env.GCLOUD_PROJECT?.trim();
	if (fromConfigOrEnv) return fromConfigOrEnv;
	if (options.allowMetadataLookup === false) return null;
	const fetchImpl = options.fetchImpl ?? fetch;
	const url = options.metadataProjectUrl ?? METADATA_PROJECT_URL;
	const timeoutMs = options.metadataTimeoutMs ?? DEFAULT_PROJECT_TIMEOUT_MS;
	try {
		const res = await fetchImpl(url, {
			method: "GET",
			headers: { "Metadata-Flavor": "Google" },
			signal: AbortSignal.timeout(timeoutMs)
		});
		if (!res.ok) return null;
		const text = (await res.text()).trim();
		return text.length > 0 ? text : null;
	} catch {
		return null;
	}
}

//#endregion
//#region src/storage/local-workflow-store.ts
/**
* Local implementation of `WorkflowStateStore` backed by SQLite tables (`cases`,
* `overrides`, `digests`, `alert_reads`) alongside the existing `WatchlistStore`.
*/
var LocalWorkflowStore = class {
	db;
	watchlists;
	constructor(options) {
		const db = options.db ?? options.repo?.getDatabase();
		if (!db) throw new Error("LocalWorkflowStore requires either `repo` or `db`");
		this.db = db;
		this.watchlists = options.watchlists;
		this.ensureSchema();
	}
	ensureSchema() {
		this.db.exec(`
      CREATE TABLE IF NOT EXISTS cases (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        severity INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
      CREATE INDEX IF NOT EXISTS idx_cases_severity ON cases(severity);
      CREATE INDEX IF NOT EXISTS idx_cases_updated_at ON cases(updated_at);

      CREATE TABLE IF NOT EXISTS overrides (
        mention_id TEXT PRIMARY KEY,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_overrides_updated_at ON overrides(updated_at);

      CREATE TABLE IF NOT EXISTS digests (
        id TEXT PRIMARY KEY,
        date_from TEXT NOT NULL,
        date_to TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_digests_generated_at ON digests(generated_at);

      CREATE TABLE IF NOT EXISTS alert_reads (
        alert_id TEXT PRIMARY KEY,
        read_at TEXT NOT NULL
      );
    `);
	}
	listCases(filter) {
		const conditions = [];
		const params = [];
		if (filter?.status) {
			conditions.push("status = ?");
			params.push(filter.status);
		}
		if (filter?.minSeverity !== void 0) {
			conditions.push("severity >= ?");
			params.push(filter.minSeverity);
		}
		const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
		const rows = this.db.prepare(`SELECT payload_json FROM cases ${whereClause} ORDER BY updated_at DESC`).all(...params);
		const results = [];
		for (const row of rows) try {
			const parsed = incidentCaseSchema.safeParse(JSON.parse(row.payload_json));
			if (parsed.success) results.push(parsed.data);
		} catch {}
		return results;
	}
	getCase(id) {
		const row = this.db.prepare("SELECT payload_json FROM cases WHERE id = ?").get(id);
		if (!row) return void 0;
		try {
			const parsed = incidentCaseSchema.safeParse(JSON.parse(row.payload_json));
			return parsed.success ? parsed.data : void 0;
		} catch {
			return;
		}
	}
	async upsertCase(record) {
		const parsed = incidentCaseSchema.parse(record);
		this.db.prepare(`
        INSERT INTO cases (id, status, severity, updated_at, payload_json)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          severity = excluded.severity,
          updated_at = excluded.updated_at,
          payload_json = excluded.payload_json
      `).run(parsed.id, parsed.status, parsed.severity, parsed.updatedAt, JSON.stringify(parsed));
		return parsed;
	}
	async deleteCase(id) {
		const res = this.db.prepare("DELETE FROM cases WHERE id = ?").run(id);
		return Number(res.changes) > 0;
	}
	getOverride(mentionId) {
		const row = this.db.prepare("SELECT payload_json FROM overrides WHERE mention_id = ?").get(mentionId);
		if (!row) return void 0;
		try {
			const parsed = labelOverrideSchema.safeParse(JSON.parse(row.payload_json));
			return parsed.success ? parsed.data : void 0;
		} catch {
			return;
		}
	}
	listOverrides(mentionIds) {
		let rows;
		if (mentionIds && mentionIds.length > 0) {
			const uniqueIds = [...new Set(mentionIds)];
			const placeholders = uniqueIds.map(() => "?").join(", ");
			rows = this.db.prepare(`SELECT payload_json FROM overrides WHERE mention_id IN (${placeholders}) ORDER BY updated_at DESC`).all(...uniqueIds);
		} else rows = this.db.prepare("SELECT payload_json FROM overrides ORDER BY updated_at DESC").all();
		const results = [];
		for (const row of rows) try {
			const parsed = labelOverrideSchema.safeParse(JSON.parse(row.payload_json));
			if (parsed.success) results.push(parsed.data);
		} catch {}
		return results;
	}
	async upsertOverride(override) {
		const parsed = labelOverrideSchema.parse(override);
		this.db.prepare(`
        INSERT INTO overrides (mention_id, updated_at, payload_json)
        VALUES (?, ?, ?)
        ON CONFLICT(mention_id) DO UPDATE SET
          updated_at = excluded.updated_at,
          payload_json = excluded.payload_json
      `).run(parsed.mentionId, parsed.updatedAt, JSON.stringify(parsed));
		return parsed;
	}
	async deleteOverrides(mentionIds) {
		const cleanIds = [...new Set(mentionIds.map((id) => id.trim()).filter(Boolean))];
		if (cleanIds.length === 0) return 0;
		const placeholders = cleanIds.map(() => "?").join(", ");
		const res = this.db.prepare(`DELETE FROM overrides WHERE mention_id IN (${placeholders})`).run(...cleanIds);
		return Number(res.changes ?? 0);
	}
	listDigests(limit = 50) {
		const safeLimit = Math.max(1, Math.min(200, limit));
		const rows = this.db.prepare("SELECT payload_json FROM digests ORDER BY generated_at DESC LIMIT ?").all(safeLimit);
		const results = [];
		for (const row of rows) try {
			const parsed = pressDigestRecordSchema.safeParse(JSON.parse(row.payload_json));
			if (parsed.success) results.push(parsed.data);
		} catch {}
		return results;
	}
	async saveDigest(digest) {
		const parsed = pressDigestRecordSchema.parse(digest);
		this.db.prepare(`
        INSERT INTO digests (id, date_from, date_to, generated_at, payload_json)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          date_from = excluded.date_from,
          date_to = excluded.date_to,
          generated_at = excluded.generated_at,
          payload_json = excluded.payload_json
      `).run(parsed.id, parsed.dateFrom, parsed.dateTo, parsed.generatedAt, JSON.stringify(parsed));
		return parsed;
	}
	listWatchlists() {
		return this.watchlists.listWatchlists();
	}
	getWatchlist(id) {
		return this.watchlists.getWatchlist(id);
	}
	async upsertWatchlist(record) {
		const parsed = watchlistRecordSchema.parse(record);
		return this.watchlists.upsertWatchlist(parsed);
	}
	async deleteWatchlist(id) {
		return this.watchlists.deleteWatchlist(id);
	}
	getReadMap() {
		const rows = this.db.prepare("SELECT alert_id, read_at FROM alert_reads").all();
		return new Map(rows.map((r) => [r.alert_id, r.read_at]));
	}
	mergeReadState(alert, readMap) {
		const readAt = alert.readAt ?? readMap.get(alert.alertId);
		return readAt ? {
			...alert,
			readAt
		} : alert;
	}
	listAlerts() {
		const readMap = this.getReadMap();
		return this.watchlists.listAlerts().map((a) => this.mergeReadState(a, readMap));
	}
	listUnreadAlerts() {
		return this.listAlerts().filter((a) => !a.readAt);
	}
	findAlertByDedupKey(dedupKey) {
		const found = this.watchlists.findAlertByDedupKey(dedupKey);
		if (!found) return void 0;
		return this.mergeReadState(found, this.getReadMap());
	}
	async recordAlert(alert) {
		const parsed = alertHistoryRecordSchema.parse(alert);
		const saved = await this.watchlists.recordAlert(parsed);
		if (parsed.readAt) {
			this.db.prepare(`
          INSERT INTO alert_reads (alert_id, read_at)
          VALUES (?, ?)
          ON CONFLICT(alert_id) DO UPDATE SET read_at = excluded.read_at
        `).run(parsed.alertId, parsed.readAt);
			return {
				...saved,
				readAt: parsed.readAt
			};
		}
		return saved;
	}
	async markAlertRead(alertId) {
		if (!this.watchlists.listAlerts().some((a) => a.alertId === alertId)) return false;
		const nowIso = (/* @__PURE__ */ new Date()).toISOString();
		this.db.prepare(`
        INSERT INTO alert_reads (alert_id, read_at)
        VALUES (?, ?)
        ON CONFLICT(alert_id) DO NOTHING
      `).run(alertId, nowIso);
		return true;
	}
	close() {}
};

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
	const tokens = raw.trim().normalize("NFC").split(/\s+/).map((t) => t.replace(/["'*^()[\]{}:]/g, "").trim()).filter(Boolean);
	if (tokens.length === 0) return "";
	if (tokens.length <= 2) return `"${tokens.join(" ")}"`;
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

      CREATE TABLE IF NOT EXISTS cases (
        id TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        severity INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(status);
      CREATE INDEX IF NOT EXISTS idx_cases_severity ON cases(severity);
      CREATE INDEX IF NOT EXISTS idx_cases_updated_at ON cases(updated_at);

      CREATE TABLE IF NOT EXISTS overrides (
        mention_id TEXT PRIMARY KEY,
        updated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_overrides_updated_at ON overrides(updated_at);

      CREATE TABLE IF NOT EXISTS digests (
        id TEXT PRIMARY KEY,
        date_from TEXT NOT NULL,
        date_to TEXT NOT NULL,
        generated_at TEXT NOT NULL,
        payload_json TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_digests_generated_at ON digests(generated_at);

      CREATE TABLE IF NOT EXISTS alert_reads (
        alert_id TEXT PRIMARY KEY,
        read_at TEXT NOT NULL
      );
    `);
	}
	/** Exposes the underlying SQLite connection for co-located local workflow tables. */
	getDatabase() {
		return this.db;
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
	deleteByIds(ids) {
		const cleanIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
		if (cleanIds.length === 0) return 0;
		const placeholders = cleanIds.map(() => "?").join(", ");
		this.db.exec("BEGIN");
		try {
			this.db.prepare(`DELETE FROM mentions_fts WHERE mention_id IN (${placeholders})`).run(...cleanIds);
			const res = this.db.prepare(`DELETE FROM mentions WHERE id IN (${placeholders})`).run(...cleanIds);
			this.db.exec("COMMIT");
			return Number(res.changes ?? 0);
		} catch (error) {
			this.db.exec("ROLLBACK");
			throw error;
		}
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
		const limit = Math.max(1, Math.min(5e3, filter.limit ?? 50));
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
		}
		const consolidated = consolidateMentionClusters(includedMentions);
		for (const [clusterKey, items] of consolidated.entries()) {
			const first = items[0];
			let rep = first;
			let engagement = 0;
			let readCount = null;
			let maxCrisis = first.crisisLevel;
			for (const m of items) {
				engagement += m.engagementTotal;
				if (m.readCount !== null) readCount = (readCount ?? 0) + m.readCount;
				if (m.crisisLevel > maxCrisis) maxCrisis = m.crisisLevel;
				if (m.publisherTier < rep.publisherTier) rep = m;
			}
			clusterMap.set(clusterKey, {
				count: items.length,
				rep,
				engagement,
				readCount,
				maxCrisis
			});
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
	healthSignals(fromIso, toIso, separateIds) {
		return this.db.prepare(`
      SELECT
        CASE WHEN id IN (SELECT value FROM json_each(?)) THEN id END AS separate_id,
        sentiment,
        crisis_level,
        COUNT(*) AS cnt
      FROM mentions
      WHERE published_at >= ? AND published_at <= ?
      GROUP BY 1, 2, 3
    `).all(JSON.stringify(separateIds), fromIso, toIso).map((r) => ({
			id: r.separate_id,
			sentiment: r.sentiment,
			crisisLevel: Math.max(0, Math.min(3, Number(r.crisis_level ?? 0))),
			count: Number(r.cnt)
		}));
	}
	findRecentForClustering(windowStartIso, limit = 200) {
		return this.db.prepare(`
      SELECT id, title, published_at, event_cluster_id, summary, content
      FROM mentions
      WHERE published_at >= ?
      ORDER BY published_at DESC
      LIMIT ?
    `).all(windowStartIso, limit).map((r) => ({
			id: r.id,
			title: r.title,
			publishedAt: r.published_at,
			eventClusterId: r.event_cluster_id ?? null,
			summary: r.summary ?? null,
			content: r.content ?? null
		}));
	}
	close() {
		this.db.close();
	}
};

//#endregion
//#region src/storage/watchlist-domain.ts
const mentionSourceSchema$1 = z.enum([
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
	sources: z.array(mentionSourceSchema$1),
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
const SUN_GROUP_WATCHLIST = {
	id: "sun-group",
	name: "Sun Group (Tập đoàn) — Thương hiệu, Dự án & Dư luận",
	keywords: [
		"Sun Group",
		"Sun World",
		"Sun Property",
		"Sun Hospitality",
		"Sun PhuQuoc Airways",
		"Sungroup",
		"Sun Premier Village"
	],
	excludeKeywords: [
		"tuyển dụng",
		"bán vé máy bay giá rẻ",
		"combo giá sốc",
		"rao vặt"
	],
	sources: ["rss_news", "apify"],
	enabled: true,
	crisisNegativeRatio: .3,
	crisisSpikeMultiplier: 2.5
};
const DEFAULT_WATCHLISTS = [
	SUN_GROUP_WATCHLIST,
	{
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
	},
	{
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
	}
];
/**
* Idempotently seeds default watchlists on both fresh and existing persisted stores:
* - On an empty store: inserts all `DEFAULT_WATCHLISTS` (`sun-group`, `phu-quoc`, `apec-phu-quoc`).
* - On an existing populated store: inserts `sun-group` only if missing so existing user
*   edits to `phu-quoc`, `apec-phu-quoc`, or custom watchlists are never overwritten.
*/
async function ensureDefaultWatchlists(store) {
	const existing = await store.listWatchlists();
	const added = [];
	if (existing.length === 0) {
		for (const w of DEFAULT_WATCHLISTS) {
			await store.upsertWatchlist(structuredClone(w));
			added.push(w.id);
		}
		return added;
	}
	if (!new Set(existing.map((w) => w.id)).has(SUN_GROUP_WATCHLIST.id)) {
		await store.upsertWatchlist(structuredClone(SUN_GROUP_WATCHLIST));
		added.push(SUN_GROUP_WATCHLIST.id);
	}
	return added;
}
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
	const store = {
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
	await ensureDefaultWatchlists(store);
	return store;
}

//#endregion
//#region src/storage/hybrid-factory.ts
/**
* Merges a Human-in-the-loop `LabelOverride` onto a `MentionRecord` without mutating
* the input. Used consistently across Dashboard views, KPI computation, and `dailyPressReport`.
*/
function applyOverride(mention, override) {
	if (!override) return { ...mention };
	const nextIsRelevant = override.isRelevant !== void 0 ? override.isRelevant : mention.isRelevant;
	const nextIsOldRecycled = override.isOldRecycled !== void 0 ? override.isOldRecycled : mention.isOldRecycled;
	const nextSentiment = override.sentiment !== void 0 ? override.sentiment : mention.sentiment;
	const nextCrisisLevel = override.crisisLevel !== void 0 ? override.crisisLevel : mention.crisisLevel;
	const nextTopic = override.topic !== void 0 ? override.topic : mention.topic;
	const nextSummary = override.summary !== void 0 ? override.summary : mention.summary;
	const hasLabelDecision = override.isRelevant !== void 0 || override.sentiment !== void 0 || override.crisisLevel !== void 0;
	const nextAnalysisStatus = mention.analysisStatus === "pending" && hasLabelDecision ? "analyzed" : mention.analysisStatus;
	return {
		...mention,
		analysisStatus: nextAnalysisStatus,
		isRelevant: nextIsRelevant,
		isOldRecycled: nextIsOldRecycled,
		sentiment: nextSentiment,
		crisisLevel: nextCrisisLevel,
		topic: nextTopic,
		summary: nextSummary,
		...override.socialCareTag !== void 0 ? { socialCareTag: override.socialCareTag } : {},
		...override.handledStatus !== void 0 ? { handledStatus: override.handledStatus } : {},
		userOverridden: override.userOverridden,
		...override.note !== void 0 ? { overrideNote: override.note } : {},
		overrideUpdatedAt: override.updatedAt
	};
}
/** Wraps a synchronous `MentionRepository` in an always-async `AsyncMentionRepository` adapter. */
function wrapSyncMentionRepository(repo) {
	return {
		async upsertMany(mentions) {
			return repo.upsertMany(mentions);
		},
		async getByIds(ids) {
			return repo.getByIds(ids);
		},
		...repo.deleteByIds ? { async deleteByIds(ids) {
			return repo.deleteByIds(ids);
		} } : {},
		async updateMediaText(id, mediaText, contentIfEmpty) {
			return repo.updateMediaText(id, mediaText, contentIfEmpty);
		},
		async saveAnalysis(items) {
			return repo.saveAnalysis(items);
		},
		async query(filter) {
			return repo.query(filter);
		},
		async dailyPressReport(options) {
			return repo.dailyPressReport(options);
		},
		async countByPublishedWindow(fromIso, toIso) {
			return repo.countByPublishedWindow(fromIso, toIso);
		},
		async healthSignals(fromIso, toIso, separateIds) {
			return repo.healthSignals(fromIso, toIso, separateIds);
		},
		async findRecentForClustering(windowStartIso, limit) {
			return repo.findRecentForClustering(windowStartIso, limit);
		},
		async close() {
			repo.close();
		}
	};
}
function resolveDefaultDbPath(config, explicitDbPath) {
	if (explicitDbPath) return explicitDbPath;
	if (config.dataDir && config.dataDir.trim().length > 0) return join(config.dataDir.trim(), "mentions.db");
	return dshPath("data", "gaip-social-listening", "mentions.db");
}
function matchesEffectiveFilter(m, filter) {
	if (filter.dateFrom && m.publishedDate < filter.dateFrom) return false;
	if (filter.dateTo && m.publishedDate > filter.dateTo) return false;
	if (filter.channelType && m.channelType !== filter.channelType) return false;
	if (filter.sentiment && m.sentiment !== filter.sentiment) return false;
	if (filter.minCrisisLevel !== void 0 && m.crisisLevel < filter.minCrisisLevel) return false;
	if (filter.onlyRelevant === true && m.isRelevant !== true) return false;
	if (filter.excludeOldRecycled === true && m.isOldRecycled) return false;
	if (filter.analysisStatus && m.analysisStatus !== filter.analysisStatus) return false;
	if (filter.topic) {
		const needle = filter.topic.trim().normalize("NFC").toLowerCase();
		if (!(m.topic ?? "").normalize("NFC").toLowerCase().includes(needle)) return false;
	}
	return true;
}
function computeStats(items) {
	let positive = 0;
	let neutral = 0;
	let negative = 0;
	let pending = 0;
	let maxCrisis = 0;
	for (const m of items) {
		if (m.sentiment === "positive") positive += 1;
		else if (m.sentiment === "neutral") neutral += 1;
		else if (m.sentiment === "negative") negative += 1;
		if (m.analysisStatus === "pending") pending += 1;
		if (m.crisisLevel > maxCrisis) maxCrisis = m.crisisLevel;
	}
	return {
		totalMatched: items.length,
		positive,
		neutral,
		negative,
		pending,
		maxCrisisLevel: maxCrisis
	};
}
/**
* Creates the hybrid durable storage layer with 3-tier resolution:
* - Tier 1 (`storageMode !== 'local'`, BigQuery OK + Firestore OK) -> `mode: 'gcp'`,
*   `mentionsBackend: 'bigquery'`, `workflowBackend: 'firestore'`.
* - Tier 2 (`storageMode !== 'local'`, BigQuery OK + Firestore failed) -> `mode: 'gcp'`,
*   `mentionsBackend: 'bigquery'`, `workflowBackend: 'bigquery'` using `BigQueryWorkflowStore`.
* - Tier 3 (`storageMode === 'local'`, no ADC token/project, or BigQuery failed) -> `mode: 'local'`,
*   `mentionsBackend: 'sqlite'`, `workflowBackend: 'local'` without crashing startup.
*/
async function createHybridStorage(options) {
	const { config, logger } = options;
	const fetchImpl = options.fetchImpl ?? fetch;
	const env = options.env ?? process.env;
	const requestedMode = config.storageMode ?? "auto";
	let mentions;
	let workflow;
	let status;
	let ownedSqliteRepo;
	let ownedWatchlists;
	const initLocal = (fallbackReason) => {
		const sqliteRepo = options.sqliteRepo ?? new SqliteMentionRepository(resolveDefaultDbPath(config, options.dbPath));
		if (!options.sqliteRepo) ownedSqliteRepo = sqliteRepo;
		const watchlists = options.watchlists ?? new MemoryWatchlistStore(true);
		if (!options.watchlists) ownedWatchlists = watchlists;
		mentions = wrapSyncMentionRepository(sqliteRepo);
		workflow = new LocalWorkflowStore({
			repo: sqliteRepo,
			watchlists
		});
		status = {
			mode: "local",
			mentionsBackend: "sqlite",
			workflowBackend: "local",
			...fallbackReason ? { fallbackReason } : {}
		};
	};
	if (requestedMode === "local") initLocal();
	else {
		let fallbackReason;
		try {
			const tokenProvider = options.tokenProvider ?? new AccessTokenProvider({
				fetchImpl,
				env,
				...options.tokenProviderOptions
			});
			const [token, projectId] = await Promise.all([tokenProvider.getAccessToken(), resolveGcpProjectId(config.gcpProjectId, {
				fetchImpl,
				env
			})]);
			if (!token) fallbackReason = "GCP ADC access token unavailable";
			else if (!projectId) fallbackReason = "GCP project ID not configured or discoverable";
			else {
				const datasetId = config.gcpBigQueryDataset?.trim() || DEFAULT_BQ_DATASET;
				const location = config.gcpLocation?.trim() || DEFAULT_BQ_LOCATION;
				const bqRepo = new BigQueryMentionRepository({
					projectId,
					datasetId,
					location,
					tokenProvider,
					fetchImpl
				});
				const firestoreStore = new FirestoreWorkflowStore({
					projectId,
					tokenProvider,
					fetchImpl
				});
				const [bqProbe, fsProbe] = await Promise.all([bqRepo.probe(), firestoreStore.probe()]);
				if (!bqProbe.ok) fallbackReason = bqProbe.error ?? "BigQuery probe failed";
				else if (fsProbe.ok) {
					await bqRepo.ensureTables();
					mentions = bqRepo;
					workflow = firestoreStore;
					status = {
						mode: "gcp",
						mentionsBackend: "bigquery",
						workflowBackend: "firestore",
						gcpProjectId: projectId,
						bigQueryDataset: datasetId
					};
					logger?.info?.(`[gaip-social-listening] Cloud storage active: BigQuery (${projectId}.${datasetId}) + Firestore`);
				} else {
					const bqWorkflow = new BigQueryWorkflowStore({
						projectId,
						datasetId,
						location,
						tokenProvider,
						fetchImpl
					});
					await Promise.all([bqRepo.ensureTables(), bqWorkflow.ensureTables()]);
					const bqFallbackReason = `Firestore unavailable (${fsProbe.error ?? "Firestore probe failed"}); using BigQuery workflow store`;
					mentions = bqRepo;
					workflow = bqWorkflow;
					status = {
						mode: "gcp",
						mentionsBackend: "bigquery",
						workflowBackend: "bigquery",
						gcpProjectId: projectId,
						bigQueryDataset: datasetId,
						fallbackReason: bqFallbackReason
					};
					logger?.warn?.(`[gaip-social-listening] Cloud storage active (BigQuery-only workflow): ${bqFallbackReason}`);
				}
			}
		} catch (error) {
			fallbackReason = error instanceof Error ? error.message : String(error);
		}
		if (!mentions || !workflow || !status) {
			logger?.warn?.(`[gaip-social-listening] Falling back to local storage: ${fallbackReason ?? "unknown reason"}`);
			initLocal(fallbackReason ?? "GCP storage initialization failed");
		}
	}
	const activeMentions = mentions;
	const activeWorkflow = workflow;
	const activeStatus = status;
	async function deleteMentions(ids) {
		const cleanIds = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
		if (cleanIds.length === 0) return 0;
		if (!activeMentions.deleteByIds) throw new Error("Backend lưu trữ hiện tại không hỗ trợ xóa bài viết.");
		const deletedCount = await activeMentions.deleteByIds(cleanIds);
		if (activeWorkflow.deleteOverrides) await activeWorkflow.deleteOverrides(cleanIds);
		return deletedCount;
	}
	async function getEffectiveMentions(filter = {}) {
		const limit = Math.max(1, Math.min(5e3, filter.limit ?? 50));
		const fetchLimit = Math.max(2e3, limit);
		const [baseResult, overrides] = await Promise.all([activeMentions.query({
			dateFrom: filter.dateFrom,
			dateTo: filter.dateTo,
			channelType: filter.channelType,
			search: filter.search,
			limit: fetchLimit
		}), activeWorkflow.listOverrides()]);
		const overrideMap = new Map(overrides.map((o) => [o.mentionId, o]));
		const mergedAll = baseResult.items.map((m) => applyOverride(m, overrideMap.get(m.id))).filter((m) => matchesEffectiveFilter(m, filter)).sort((a, b) => {
			if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel;
			return b.publishedAt.localeCompare(a.publishedAt);
		});
		return {
			items: mergedAll.slice(0, limit),
			stats: computeStats(mergedAll)
		};
	}
	async function getEffectiveDailyPressReport(reportOptions) {
		const [baseResult, overrides] = await Promise.all([activeMentions.query({
			dateFrom: reportOptions.dateFrom,
			dateTo: reportOptions.dateTo,
			channelType: reportOptions.channelType === "press" || reportOptions.channelType === "social" ? reportOptions.channelType : void 0,
			limit: 2e3
		}), activeWorkflow.listOverrides()]);
		const overrideMap = new Map(overrides.map((o) => [o.mentionId, o]));
		return buildDailyPressReportFromMentions(baseResult.items.map((m) => applyOverride(m, overrideMap.get(m.id))), reportOptions);
	}
	async function exportBackup(exportOptions = {}) {
		const [watchlists, cases, overrides, digests, mentionRes] = await Promise.all([
			activeWorkflow.listWatchlists(),
			activeWorkflow.listCases(),
			activeWorkflow.listOverrides(),
			activeWorkflow.listDigests(exportOptions.digestLimit ?? 100),
			activeMentions.query({
				dateFrom: exportOptions.dateFrom,
				dateTo: exportOptions.dateTo,
				limit: Math.max(1, Math.min(200, exportOptions.mentionLimit ?? 200))
			})
		]);
		return backupBundleSchema.parse({
			version: 2,
			exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
			sourceBackend: activeStatus.mode,
			watchlists,
			cases,
			overrides,
			mentions: mentionRes.items,
			digests
		});
	}
	async function importBackup(rawBundle) {
		const bundle = backupBundleSchema.parse(rawBundle);
		const [existingWatchlists, existingCases, existingOverrides, existingDigests] = await Promise.all([
			activeWorkflow.listWatchlists(),
			activeWorkflow.listCases(),
			activeWorkflow.listOverrides(),
			activeWorkflow.listDigests(200)
		]);
		const existingWatchlistIds = new Set(existingWatchlists.map((w) => w.id));
		const existingCaseMap = new Map(existingCases.map((c) => [c.id, c]));
		const existingOverrideMap = new Map(existingOverrides.map((o) => [o.mentionId, o]));
		const existingDigestIds = new Set(existingDigests.map((d) => d.id));
		let watchlistsRestored = 0;
		let watchlistsSkipped = 0;
		for (const w of bundle.watchlists) {
			if (existingWatchlistIds.has(w.id)) {
				watchlistsSkipped += 1;
				continue;
			}
			await activeWorkflow.upsertWatchlist(w);
			existingWatchlistIds.add(w.id);
			watchlistsRestored += 1;
		}
		let casesRestored = 0;
		let casesSkipped = 0;
		for (const c of bundle.cases) {
			const existing = existingCaseMap.get(c.id);
			if (existing && existing.updatedAt >= c.updatedAt) {
				casesSkipped += 1;
				continue;
			}
			await activeWorkflow.upsertCase(c);
			existingCaseMap.set(c.id, c);
			casesRestored += 1;
		}
		let overridesRestored = 0;
		let overridesSkipped = 0;
		for (const o of bundle.overrides) {
			const existing = existingOverrideMap.get(o.mentionId);
			if (existing && existing.updatedAt >= o.updatedAt) {
				overridesSkipped += 1;
				continue;
			}
			await activeWorkflow.upsertOverride(o);
			existingOverrideMap.set(o.mentionId, o);
			overridesRestored += 1;
		}
		const mentionSummary = await activeMentions.upsertMany(bundle.mentions);
		let digestsRestored = 0;
		let digestsSkipped = 0;
		for (const d of bundle.digests) {
			if (existingDigestIds.has(d.id)) {
				digestsSkipped += 1;
				continue;
			}
			await activeWorkflow.saveDigest(d);
			existingDigestIds.add(d.id);
			digestsRestored += 1;
		}
		const totalRestored = watchlistsRestored + casesRestored + overridesRestored + mentionSummary.inserted + mentionSummary.updated + digestsRestored;
		const totalSkipped = watchlistsSkipped + casesSkipped + overridesSkipped + mentionSummary.deduplicated + digestsSkipped;
		return {
			watchlists: {
				restored: watchlistsRestored,
				skipped: watchlistsSkipped
			},
			cases: {
				restored: casesRestored,
				skipped: casesSkipped
			},
			overrides: {
				restored: overridesRestored,
				skipped: overridesSkipped
			},
			mentions: {
				inserted: mentionSummary.inserted,
				updated: mentionSummary.updated,
				deduplicated: mentionSummary.deduplicated
			},
			digests: {
				restored: digestsRestored,
				skipped: digestsSkipped
			},
			totalRestored,
			totalSkipped
		};
	}
	async function close() {
		await activeWorkflow.close();
		if (ownedWatchlists) await ownedWatchlists.close();
		if (ownedSqliteRepo) ownedSqliteRepo.close();
		else if (!options.sqliteRepo) await activeMentions.close();
	}
	return {
		mentions: activeMentions,
		workflow: activeWorkflow,
		status: activeStatus,
		applyOverride,
		deleteMentions,
		getEffectiveMentions,
		getEffectiveDailyPressReport,
		exportBackup,
		importBackup,
		close
	};
}

//#endregion
//#region src/api/routes.ts
const ISO_DATE_RE$2 = /^\d{4}-\d{2}-\d{2}$/;
const WEBHOOK_TIMEOUT_MS = 1e4;
const TEAMS_WORKFLOW_URL_RE = /logic\.azure\.com|powerplatform\.com|environment\.api\.powerplatform/i;
const OVERVIEW_DEFAULT_DISPLAY_LIMIT = 200;
const OVERVIEW_AGGREGATION_LIMIT = 2e3;
const DEFAULT_TRIAGE_BATCH_SIZE = 20;
const MAX_TRIAGE_BATCH_SIZE = 25;
const MAX_FETCH_AUTO_TRIAGE = 60;
const isoDateStringSchema = z.string().regex(ISO_DATE_RE$2, "Yêu cầu định dạng ngày YYYY-MM-DD");
const fetchRequestSchema = z.object({
	apifyManual: z.boolean().optional(),
	watchlistId: z.string().min(1).optional(),
	keywords: z.array(z.string().min(1)).optional(),
	sources: z.array(mentionSourceSchema).optional(),
	sinceHours: z.number().int().min(1).max(720).optional(),
	limit: z.number().int().min(1).max(200).optional(),
	runTriage: z.boolean().optional()
});
const overrideRequestSchema = z.object({
	mentionId: z.string().min(1, "Thiếu mentionId"),
	isRelevant: z.boolean().optional(),
	isOldRecycled: z.boolean().optional(),
	sentiment: sentimentSchema.optional(),
	crisisLevel: crisisLevelSchema.optional(),
	topic: z.string().optional(),
	summary: z.string().optional(),
	socialCareTag: socialCareTagSchema.optional(),
	handledStatus: handledStatusSchema.optional(),
	userOverridden: z.boolean().optional(),
	note: z.string().optional()
});
const deleteMentionsRequestSchema = z.object({
	action: z.literal("delete_mentions"),
	mentionIds: z.array(z.string().min(1, "mentionId không được rỗng")).min(1, "Cần ít nhất 1 mentionId để xóa").max(100, "Chỉ được xóa tối đa 100 bài mỗi lần")
});
const checklistInputSchema = z.object({
	id: z.string().min(1).optional(),
	window: z.string().min(1),
	department: z.string().min(1),
	action: z.string().min(1),
	done: z.boolean().optional(),
	updatedAt: z.string().optional()
});
const attachMentionInputSchema = z.object({
	id: z.string().min(1).optional(),
	source: mentionSourceSchema.optional(),
	channelType: channelTypeSchema.optional(),
	channel: channelTypeSchema.optional(),
	publisher: z.string().optional(),
	sourceName: z.string().optional(),
	publisherTier: publisherTierSchema.optional(),
	tier: publisherTierSchema.optional(),
	url: z.string().min(1),
	title: z.string().min(1),
	content: z.string().optional(),
	snippet: z.string().optional(),
	publishedAt: z.string().optional(),
	publishedDate: z.string().optional()
});
const casesPostSchema = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("create"),
		title: z.string().min(1).optional(),
		clusterId: z.string().optional(),
		mentionIds: z.array(z.string().min(1)).optional(),
		severity: crisisLevelSchema.optional(),
		assignee: z.string().optional(),
		summary: z.string().optional(),
		notes: z.string().optional(),
		checklist: z.array(checklistInputSchema).optional()
	}),
	z.object({
		action: z.literal("update"),
		id: z.string().min(1).optional(),
		caseId: z.string().min(1).optional(),
		title: z.string().min(1).optional(),
		status: caseStatusSchema.optional(),
		severity: crisisLevelSchema.optional(),
		assignee: z.string().nullable().optional(),
		summary: z.string().optional(),
		notes: z.string().optional(),
		mentionIds: z.array(z.string().min(1)).optional(),
		checklist: z.array(caseChecklistItemSchema).optional()
	}),
	z.object({
		action: z.literal("flow"),
		id: z.string().min(1).optional(),
		caseId: z.string().min(1).optional(),
		flow: flowOpSchema
	}),
	z.object({
		action: z.literal("toggle_checklist"),
		id: z.string().min(1).optional(),
		caseId: z.string().min(1).optional(),
		checklistItemId: z.string().min(1),
		done: z.boolean().optional()
	}),
	z.object({
		action: z.literal("delete"),
		id: z.string().min(1).optional(),
		caseId: z.string().min(1).optional()
	}),
	z.object({
		action: z.literal("spread_radar"),
		id: z.string().min(1).optional(),
		caseId: z.string().min(1).optional()
	}),
	z.object({
		action: z.literal("attach_mentions"),
		id: z.string().min(1).optional(),
		caseId: z.string().min(1).optional(),
		mentions: z.array(attachMentionInputSchema).optional(),
		mentionIds: z.array(z.string().min(1)).optional()
	})
]);
const reportPostSchema = z.object({
	dateFrom: isoDateStringSchema,
	dateTo: isoDateStringSchema,
	channelType: z.enum([
		"press",
		"social",
		"all"
	]).optional(),
	title: z.string().min(1).optional(),
	saveDigest: z.boolean().optional(),
	includeUnanalyzed: z.boolean().optional()
});
const watchlistsPostSchema = z.discriminatedUnion("action", [
	z.object({
		action: z.literal("upsert"),
		watchlist: watchlistRecordSchema
	}),
	z.object({
		action: z.literal("delete"),
		id: z.string().min(1).optional(),
		watchlistId: z.string().min(1).optional()
	}),
	z.object({
		action: z.literal("toggle_source"),
		enabledSources: z.array(mentionSourceSchema)
	})
]);
const alertPostSchema = z.discriminatedUnion("action", [z.object({
	action: z.literal("mark_read"),
	alertId: z.string().min(1)
}), z.object({
	action: z.literal("send_webhook"),
	caseId: z.string().min(1).optional(),
	clusterId: z.string().min(1).optional(),
	level: z.union([
		z.literal(1),
		z.literal(2),
		z.literal(3)
	]),
	title: z.string().min(1),
	summary: z.string().min(1),
	mentionIds: z.array(z.string().min(1)).optional(),
	recommendedAction: z.string().optional(),
	dryRun: z.boolean().optional()
})]);
function isAbortError(error, signal) {
	if (signal?.aborted) return true;
	if (error instanceof ActionEngineError && error.code === "LLM_ABORTED") return true;
	if (error instanceof Error && (error.name === "AbortError" || error.message === "The operation was aborted")) return true;
	return false;
}
function checkAborted(signal) {
	if (signal?.aborted) return jsonError(499, "ABORTED", "Yêu cầu đã bị hủy bởi người dùng.");
	return null;
}
async function readJsonBody(request) {
	const aborted = checkAborted(request.signal);
	if (aborted) return {
		ok: false,
		response: aborted
	};
	try {
		const raw = await request.text();
		if (!raw.trim()) return {
			ok: true,
			value: {}
		};
		return {
			ok: true,
			value: JSON.parse(raw)
		};
	} catch (error) {
		if (isAbortError(error, request.signal)) return {
			ok: false,
			response: jsonError(499, "ABORTED", "Yêu cầu đã bị hủy.")
		};
		return {
			ok: false,
			response: jsonError(400, "INVALID_INPUT", "Nội dung JSON gửi lên không hợp lệ.")
		};
	}
}
function formatZodIssues(error) {
	return error.issues.slice(0, 8).map((issue) => ({
		path: issue.path.join(".") || "root",
		message: issue.message
	}));
}
function dedupeStrings$3(items) {
	const seen = /* @__PURE__ */ new Set();
	const out = [];
	for (const raw of items) {
		const trimmed = raw.trim();
		if (!trimmed || seen.has(trimmed)) continue;
		seen.add(trimmed);
		out.push(trimmed);
	}
	return out;
}
function requireWorkflow(runtime) {
	if (!runtime.workflow) throw new Error("Kho trạng thái sự vụ (workflow) chưa được khởi tạo.");
	return runtime.workflow;
}
function getStorageStatus(runtime) {
	return runtime.storageStatus ?? runtime.storage?.status ?? {
		mode: "local",
		mentionsBackend: "sqlite",
		workflowBackend: "local"
	};
}
function getEnabledSources(runtime) {
	return runtime.enabledSources ? [...runtime.enabledSources] : [...runtime.config.enabledSources];
}
async function queryEffectiveMentions(runtime, query) {
	const baseFilter = {
		dateFrom: query.dateFrom,
		dateTo: query.dateTo,
		channelType: query.channelType && query.channelType !== "all" ? query.channelType : void 0,
		sentiment: query.sentiment && query.sentiment !== "all" ? query.sentiment : void 0,
		minCrisisLevel: query.minCrisisLevel,
		onlyRelevant: query.onlyRelevant,
		excludeOldRecycled: query.excludeOldRecycled,
		search: query.search,
		limit: OVERVIEW_AGGREGATION_LIMIT
	};
	let items;
	if (runtime.storage) items = (await runtime.storage.getEffectiveMentions(baseFilter)).items;
	else {
		const base = runtime.mentionsAsync ? await runtime.mentionsAsync.query({
			...baseFilter,
			limit: OVERVIEW_AGGREGATION_LIMIT
		}) : runtime.repo.query({
			...baseFilter,
			limit: OVERVIEW_AGGREGATION_LIMIT
		});
		const overrides = runtime.workflow ? await runtime.workflow.listOverrides() : [];
		const overrideMap = new Map(overrides.map((o) => [o.mentionId, o]));
		items = base.items.map((m) => applyOverride(m, overrideMap.get(m.id))).filter((m) => {
			if (baseFilter.sentiment && m.sentiment !== baseFilter.sentiment) return false;
			if (baseFilter.minCrisisLevel !== void 0 && m.crisisLevel < baseFilter.minCrisisLevel) return false;
			if (baseFilter.onlyRelevant === true && m.isRelevant !== true) return false;
			if (baseFilter.excludeOldRecycled === true && m.isOldRecycled) return false;
			return true;
		});
	}
	return items.filter((m) => {
		if (query.socialCareTag && query.socialCareTag !== "all") {
			if ((m.socialCareTag ?? "normal") !== query.socialCareTag) return false;
		}
		if (query.handledStatus && query.handledStatus !== "all") {
			if ((m.handledStatus ?? "new") !== query.handledStatus) return false;
		}
		return true;
	});
}
async function queryEffectivePendingMentions(runtime, limit) {
	let effectiveItems;
	if (runtime.storage) effectiveItems = (await runtime.storage.getEffectiveMentions({
		analysisStatus: "pending",
		limit: OVERVIEW_AGGREGATION_LIMIT
	})).items;
	else {
		const base = runtime.mentionsAsync ? await runtime.mentionsAsync.query({
			analysisStatus: "pending",
			limit: OVERVIEW_AGGREGATION_LIMIT
		}) : runtime.repo.query({
			analysisStatus: "pending",
			limit: OVERVIEW_AGGREGATION_LIMIT
		});
		const overrides = runtime.workflow ? await runtime.workflow.listOverrides() : [];
		const overrideMap = new Map(overrides.map((o) => [o.mentionId, o]));
		effectiveItems = base.items.map((m) => applyOverride(m, overrideMap.get(m.id))).filter((m) => m.analysisStatus === "pending");
	}
	const eligible = effectiveItems.filter((m) => m.analysisStatus === "pending" && m.userOverridden !== true);
	const cap = Math.max(0, limit);
	return {
		items: cap > 0 ? eligible.slice(0, cap) : [],
		totalPending: eligible.length
	};
}
async function persistTriageItems(runtime, items, overrideMap, nowIso) {
	if (items.length === 0) return;
	const updates = items.map((item) => ({
		id: item.id,
		isRelevant: item.isRelevant,
		isOldRecycled: item.isOldRecycled,
		sentiment: item.sentiment,
		crisisLevel: item.crisisLevel,
		topic: item.topic,
		summary: item.summary
	}));
	let needsOverrideFallback = false;
	try {
		if ((runtime.mentionsAsync ? await runtime.mentionsAsync.saveAnalysis(updates) : runtime.repo.saveAnalysis(updates)).updated < updates.length) needsOverrideFallback = true;
	} catch (err) {
		if (!runtime.workflow) throw err;
		needsOverrideFallback = true;
	}
	const workflow = runtime.workflow;
	if (!workflow) return;
	for (const item of items) {
		const existing = overrideMap.get(item.id);
		if (existing?.userOverridden) continue;
		const hasNonNormalTag = Boolean(item.socialCareTag && item.socialCareTag !== "normal");
		if (needsOverrideFallback || existing || hasNonNormalTag) {
			const nextOverride = {
				...existing ?? {},
				mentionId: item.id,
				isRelevant: item.isRelevant,
				isOldRecycled: item.isOldRecycled,
				sentiment: item.sentiment,
				crisisLevel: item.crisisLevel,
				topic: item.topic,
				summary: item.summary,
				...hasNonNormalTag ? { socialCareTag: item.socialCareTag } : {},
				userOverridden: false,
				updatedAt: nowIso
			};
			const saved = await workflow.upsertOverride(nextOverride);
			overrideMap.set(item.id, saved);
		}
	}
}
function computeDateRange(mentions, filterDateFrom, filterDateTo) {
	let earliestMs = Number.POSITIVE_INFINITY;
	let earliestIso = null;
	let latestMs = Number.NEGATIVE_INFINITY;
	let latestIso = null;
	for (const m of mentions) {
		const raw = m.publishedAt?.trim() || (m.publishedDate ? `${m.publishedDate}T00:00:00+07:00` : "");
		if (!raw) continue;
		const ms = Date.parse(raw);
		if (!Number.isFinite(ms)) continue;
		if (ms < earliestMs) {
			earliestMs = ms;
			earliestIso = raw;
		}
		if (ms > latestMs) {
			latestMs = ms;
			latestIso = raw;
		}
	}
	return {
		earliestPublishedAt: earliestIso,
		latestPublishedAt: latestIso,
		filterDateFrom: filterDateFrom ?? null,
		filterDateTo: filterDateTo ?? null
	};
}
function formatScanWindowLabel(sinceHours) {
	if (sinceHours % 24 === 0 && sinceHours >= 72) return `${sinceHours / 24} ngày qua`;
	return `${sinceHours} giờ qua`;
}
function formatIsoDateVn(isoDate) {
	const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
	return match ? `${match[3]}/${match[2]}/${match[1]}` : isoDate;
}
function parseBoolParam(raw) {
	if (raw === null) return void 0;
	if (raw === "true" || raw === "1") return true;
	if (raw === "false" || raw === "0") return false;
	return "invalid";
}
function parseOverviewQuery(url) {
	const sp = url.searchParams;
	const rawObj = {};
	const dateFrom = sp.get("dateFrom");
	if (dateFrom !== null) {
		if (!ISO_DATE_RE$2.test(dateFrom)) return {
			ok: false,
			response: jsonError(400, "INVALID_INPUT", "Tham số dateFrom phải có định dạng YYYY-MM-DD.")
		};
		rawObj.dateFrom = dateFrom;
	}
	const dateTo = sp.get("dateTo");
	if (dateTo !== null) {
		if (!ISO_DATE_RE$2.test(dateTo)) return {
			ok: false,
			response: jsonError(400, "INVALID_INPUT", "Tham số dateTo phải có định dạng YYYY-MM-DD.")
		};
		rawObj.dateTo = dateTo;
	}
	const channelType = sp.get("channelType");
	if (channelType !== null) rawObj.channelType = channelType;
	const sentiment = sp.get("sentiment");
	if (sentiment !== null) rawObj.sentiment = sentiment;
	const minCrisisRaw = sp.get("minCrisisLevel");
	if (minCrisisRaw !== null) {
		const parsedNum = Number(minCrisisRaw);
		if (!Number.isInteger(parsedNum)) return {
			ok: false,
			response: jsonError(400, "INVALID_INPUT", "Tham số minCrisisLevel phải là số nguyên 0–3.")
		};
		rawObj.minCrisisLevel = parsedNum;
	}
	const socialCareTag = sp.get("socialCareTag");
	if (socialCareTag !== null) rawObj.socialCareTag = socialCareTag;
	const handledStatus = sp.get("handledStatus");
	if (handledStatus !== null) rawObj.handledStatus = handledStatus;
	const onlyRelevant = parseBoolParam(sp.get("onlyRelevant"));
	if (onlyRelevant === "invalid") return {
		ok: false,
		response: jsonError(400, "INVALID_INPUT", "Tham số onlyRelevant phải là true/false.")
	};
	if (onlyRelevant !== void 0) rawObj.onlyRelevant = onlyRelevant;
	const excludeOldRecycled = parseBoolParam(sp.get("excludeOldRecycled"));
	if (excludeOldRecycled === "invalid") return {
		ok: false,
		response: jsonError(400, "INVALID_INPUT", "Tham số excludeOldRecycled phải là true/false.")
	};
	if (excludeOldRecycled !== void 0) rawObj.excludeOldRecycled = excludeOldRecycled;
	const search = sp.get("search");
	if (search !== null && search.trim()) rawObj.search = search.trim();
	const limitRaw = sp.get("limit");
	if (limitRaw !== null) {
		const parsedLimit = Number(limitRaw);
		if (!Number.isInteger(parsedLimit)) return {
			ok: false,
			response: jsonError(400, "INVALID_INPUT", "Tham số limit phải là số nguyên.")
		};
		rawObj.limit = parsedLimit;
	}
	const parsed = overviewQuerySchema.safeParse(rawObj);
	if (!parsed.success) return {
		ok: false,
		response: jsonError(400, "INVALID_INPUT", "Tham số truy vấn tổng quan không hợp lệ.", formatZodIssues(parsed.error))
	};
	return {
		ok: true,
		data: parsed.data
	};
}
function buildDailySeries(mentions) {
	const byDate = /* @__PURE__ */ new Map();
	for (const m of mentions) {
		const date = m.publishedDate || "unknown";
		let row = byDate.get(date);
		if (!row) {
			row = {
				date,
				total: 0,
				press: 0,
				social: 0,
				positive: 0,
				neutral: 0,
				negative: 0
			};
			byDate.set(date, row);
		}
		row.total += 1;
		if (m.channelType === "press") row.press += 1;
		else row.social += 1;
		if (m.sentiment === "positive") row.positive += 1;
		else if (m.sentiment === "neutral") row.neutral += 1;
		else if (m.sentiment === "negative") row.negative += 1;
	}
	return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}
function buildClusterSummaries(mentions, cases) {
	const caseByCluster = /* @__PURE__ */ new Map();
	for (const c of cases) if (c.clusterId && !caseByCluster.has(c.clusterId)) caseByCluster.set(c.clusterId, c.id);
	const groups = consolidateMentionClusters(mentions, { preferredClusterIds: new Set(caseByCluster.keys()) });
	const clusters = [];
	for (const [clusterId, items] of groups.entries()) {
		const lead = [...items].sort((a, b) => {
			if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel;
			if (a.publisherTier !== b.publisherTier) return a.publisherTier - b.publisherTier;
			return b.publishedAt.localeCompare(a.publishedAt);
		})[0];
		const channelSet = new Set(items.map((m) => m.channelType));
		let maxCrisis = 0;
		let engagementTotal = 0;
		let negCount = 0;
		let posCount = 0;
		for (const m of items) {
			if (m.crisisLevel > maxCrisis) maxCrisis = m.crisisLevel;
			engagementTotal += m.engagementTotal;
			if (m.sentiment === "negative") negCount += 1;
			else if (m.sentiment === "positive") posCount += 1;
		}
		const sentiment = negCount > 0 && negCount >= posCount ? "negative" : posCount > 0 ? "positive" : lead.sentiment;
		clusters.push({
			clusterId,
			title: lead.title,
			publishedDate: lead.publishedDate,
			articleCount: items.length,
			channels: [...channelSet],
			sentiment,
			crisisLevel: maxCrisis,
			topic: lead.topic,
			summary: lead.summary,
			topUrl: lead.url,
			topPublisher: lead.publisher,
			mentionIds: items.map((m) => m.id),
			engagementTotal,
			...caseByCluster.has(clusterId) ? { caseId: caseByCluster.get(clusterId) } : {}
		});
	}
	return clusters.sort((a, b) => {
		if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel;
		if (b.articleCount !== a.articleCount) return b.articleCount - a.articleCount;
		return b.publishedDate.localeCompare(a.publishedDate);
	}).slice(0, 20);
}
async function computeHealthScore(runtime, fromIso, toIso) {
	const overrides = runtime.workflow ? await runtime.workflow.listOverrides() : [];
	return computeBrandHealth(await (runtime.mentionsAsync ?? runtime.repo).healthSignals(fromIso, toIso, healthOverrideIds(overrides)), overrides);
}
function escapeHtml(text) {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;").replaceAll("'", "&#39;");
}
function renderReportMarkdown(report) {
	const t = report.totals;
	const sourcesText = t.metricSources.length > 0 ? t.metricSources.join(", ") : "unavailable";
	const lines = [
		`# Báo cáo Báo chí & MXH theo Ngày đăng gốc (+07:00)`,
		`Khoảng ngày: ${formatIsoDatesInText(report.dateFrom)} → ${formatIsoDatesInText(report.dateTo)}`,
		`Tổng cộng: ${t.totalArticles} bài (Báo chí: ${t.pressArticles}, MXH: ${t.socialMentions}) | Sắc thái: +${t.positive} tích cực / ${t.neutral} trung tính / -${t.negative} tiêu cực`,
		`Hạng đầu báo: Tier 1 (${t.tier1Count}), Tier 2 (${t.tier2Count}), Tier 3 (${t.tier3Count}) | Nguồn chỉ số: ${sourcesText}`,
		"",
		"| Ngày đăng (+07:00) | Tổng bài | Sắc thái (+/=/−) | Lượt đọc / Tương tác | Hạng báo (T1/T2/T3) |",
		"|---|---:|---|---|---|",
		...report.byDate.map((r) => {
			const metric = r.readCountTotal !== null ? `${r.readCountTotal.toLocaleString("vi-VN")} lượt đọc` : `${r.engagementTotal.toLocaleString("vi-VN")} tương tác MXH`;
			return `| ${formatIsoDatesInText(r.publishedDate)} | ${r.totalArticles} | +${r.positive} / ${r.neutral} / -${r.negative} | ${metric} | ${r.tier1Count}/${r.tier2Count}/${r.tier3Count} |`;
		})
	];
	if (report.topClusters.length > 0) {
		lines.push("", "## Cụm sự kiện nổi bật");
		for (const c of report.topClusters.slice(0, 8)) lines.push(`- [${formatIsoDatesInText(c.publishedDate)} · ${c.articleCount} bài] **${c.title}** — ${c.publisher} (Tier ${c.publisherTier})`);
	}
	return formatIsoDatesInText(lines.join("\n"));
}
function renderReportHtml(report) {
	const rows = report.byDate.map((r) => {
		const metric = r.readCountTotal !== null ? `${r.readCountTotal.toLocaleString("vi-VN")} lượt đọc` : `${r.engagementTotal.toLocaleString("vi-VN")} tương tác MXH`;
		return `<tr><td>${escapeHtml(formatIsoDatesInText(r.publishedDate))}</td><td>${r.totalArticles}</td><td>+${r.positive} / ${r.neutral} / -${r.negative}</td><td>${escapeHtml(metric)}</td><td>${r.tier1Count}/${r.tier2Count}/${r.tier3Count}</td></tr>`;
	}).join("");
	return [
		"<!doctype html><html lang=\"vi\"><head><meta charset=\"utf-8\">",
		`<title>Báo cáo Lãnh đạo ${escapeHtml(formatIsoDatesInText(report.dateFrom))} - ${escapeHtml(formatIsoDatesInText(report.dateTo))}</title>`,
		"<style>body{font-family:system-ui,sans-serif;padding:24px;color:#111}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d1d5db;padding:8px;text-align:left}</style>",
		`</head><body><h1>Báo cáo Lãnh đạo (${escapeHtml(formatIsoDatesInText(report.dateFrom))} → ${escapeHtml(formatIsoDatesInText(report.dateTo))})</h1>`,
		`<p>Tổng số bài: ${report.totals.totalArticles} | Nguồn chỉ số: ${escapeHtml(report.totals.metricSources.join(", ") || "unavailable")}</p>`,
		"<table><thead><tr><th>Ngày đăng (+07:00)</th><th>Số bài</th><th>Sắc thái (+/=/−)</th><th>Lượt đọc / Tương tác</th><th>Tier 1/2/3</th></tr></thead>",
		`<tbody>${rows}</tbody></table></body></html>`
	].join("");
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
function createFetchHandler(runtime) {
	return async (req, slot) => {
		const bodyRes = await readJsonBody(req);
		if (!bodyRes.ok) return bodyRes.response;
		const parsed = fetchRequestSchema.safeParse(bodyRes.value);
		if (!parsed.success) return jsonError(400, "INVALID_INPUT", "Tham số quét tin không hợp lệ.", formatZodIssues(parsed.error));
		const args = parsed.data;
		let generation = null;
		let safeRelease = false;
		try {
			if (runtime.scanCoordinator) {
				generation = await runtime.scanCoordinator.acquire();
				if (!generation) return jsonError(409, "SCAN_BUSY", "Một lượt quét khác đang chạy hoặc khóa cần được kiểm tra.");
				if (runtime.storageStatus && runtime.storageStatus.mentionsBackend !== "bigquery") {
					safeRelease = true;
					return jsonError(503, "STORAGE_UNAVAILABLE", "Kho BigQuery chưa sẵn sàng để quét tin.");
				}
				if (slot && !await runtime.scanCoordinator.claimSlot(slot)) {
					safeRelease = true;
					return jsonOk({ skipped: true });
				}
				if (slot) {
					const result = await runPollerCycle(runtime, req.signal);
					safeRelease = result.failedSources.length === 0;
					return jsonOk(result);
				}
			}
			const sinceHours = args.sinceHours ?? 48;
			const defaultLimit = sinceHours >= 168 ? 100 : 50;
			const limit = args.limit ?? defaultLimit;
			const allWatchlists = runtime.workflow ? await runtime.workflow.listWatchlists() : runtime.watchlists.listWatchlists();
			let keywords = args.keywords ? dedupeStrings$3(args.keywords) : [];
			let excludeKeywords = [];
			let targetSources = [];
			if (args.watchlistId) {
				const wl = allWatchlists.find((w) => w.id === args.watchlistId);
				if (!wl) {
					safeRelease = true;
					return jsonError(404, "NOT_FOUND", `Không tìm thấy Watchlist '${args.watchlistId}'.`);
				}
				if (keywords.length === 0) keywords = [...wl.keywords];
				excludeKeywords = [...wl.excludeKeywords];
				targetSources = [...wl.sources];
			} else if (keywords.length === 0) {
				const enabled = allWatchlists.filter((w) => w.enabled);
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
			if (args.sources && args.sources.length > 0) targetSources = [...new Set(args.sources)];
			if (targetSources.length === 0) targetSources = getEnabledSources(runtime);
			if (keywords.length === 0) {
				safeRelease = true;
				return jsonOk({
					fetched: 0,
					inserted: 0,
					updated: 0,
					deduplicated: 0,
					analyzed: 0,
					sourcesRun: [],
					warnings: ["Chưa có Watchlist hoặc từ khóa nào đang bật."],
					errors: [],
					message: "Chưa có Watchlist hoặc từ khóa nào đang bật để quét tin."
				});
			}
			const warnings = [];
			let uncertain = false;
			const sourcesRun = [];
			const rawItems = [];
			for (const source of targetSources) {
				const aborted = checkAborted(req.signal);
				if (aborted) return aborted;
				const adapter = runtime.adapters[source];
				if (!adapter) continue;
				sourcesRun.push(source);
				try {
					const result = await adapter.fetch({
						keywords,
						excludeKeywords,
						sinceHours,
						limit,
						apifyManual: args.apifyManual === true && args.sources?.includes("apify") === true,
						signal: req.signal
					});
					if (result.warning) warnings.push(result.warning);
					rawItems.push(...result.items);
				} catch (error) {
					if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Đã hủy thao tác quét tin theo yêu cầu.");
					uncertain = true;
					warnings.push(`Nguồn ${source}: ${error instanceof Error ? error.message : String(error)}`);
				}
			}
			const abortedBeforeSave = checkAborted(req.signal);
			if (abortedBeforeSave) return abortedBeforeSave;
			const now = /* @__PURE__ */ new Date();
			const normalized = rawItems.map((raw) => normalizeMention(raw, now));
			const windowStartIso = computeClusterWindowStartIso(normalized, now);
			assignEventClusters(normalized, runtime.mentionsAsync ? await runtime.mentionsAsync.findRecentForClustering(windowStartIso, 300) : runtime.repo.findRecentForClustering(windowStartIso, 300));
			const abortedBeforeUpsert = checkAborted(req.signal);
			if (abortedBeforeUpsert) return abortedBeforeUpsert;
			const summary = runtime.mentionsAsync ? await runtime.mentionsAsync.upsertMany(normalized) : runtime.repo.upsertMany(normalized);
			let analyzed = 0;
			let remainingPending = 0;
			if (args.runTriage && runtime.actionEngine && summary.pendingIds.length > 0) {
				const targetIds = summary.pendingIds.slice(0, MAX_FETCH_AUTO_TRIAGE);
				const pendingRecords = runtime.mentionsAsync ? await runtime.mentionsAsync.getByIds(targetIds) : runtime.repo.getByIds(targetIds);
				const existingOverrides = runtime.workflow ? await runtime.workflow.listOverrides() : [];
				const overrideMap = new Map(existingOverrides.map((o) => [o.mentionId, o]));
				const effectiveQueue = pendingRecords.map((m) => applyOverride(m, overrideMap.get(m.id))).filter((m) => m.analysisStatus === "pending" && m.userOverridden !== true);
				for (let offset = 0; offset < effectiveQueue.length; offset += DEFAULT_TRIAGE_BATCH_SIZE) {
					const abortedInTriage = checkAborted(req.signal);
					if (abortedInTriage) return abortedInTriage;
					const chunk = effectiveQueue.slice(offset, offset + DEFAULT_TRIAGE_BATCH_SIZE);
					if (chunk.length === 0) break;
					try {
						const triageRes = await runtime.actionEngine.triageBatch({
							mentions: chunk,
							existingOverrides,
							maxBatchSize: DEFAULT_TRIAGE_BATCH_SIZE,
							signal: req.signal
						});
						if (triageRes.items.length > 0) {
							await persistTriageItems(runtime, triageRes.items, overrideMap, toVietnamIso(/* @__PURE__ */ new Date()).iso);
							analyzed += triageRes.analyzed;
						}
					} catch (err) {
						if (isAbortError(err, req.signal)) return jsonError(499, "ABORTED", "Đã hủy thao tác quét tin & phân tích AI theo yêu cầu.");
						uncertain = true;
						warnings.push(`Phân tích AI tự động tạm dừng: ${err instanceof Error ? err.message : String(err)}`);
						break;
					}
				}
				remainingPending = (await queryEffectivePendingMentions(runtime, 0)).totalPending;
			}
			const scanFromDate = formatIsoDateVn(toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - sinceHours * 3600 * 1e3)).date);
			const scanToDate = formatIsoDateVn(toVietnamIso(now).date);
			const windowLabel = formatScanWindowLabel(sinceHours);
			const fetchMessage = args.runTriage ? `Đã quét tin ${windowLabel} (${scanFromDate} – ${scanToDate}) từ [${sourcesRun.join(", ")}]: thu thập ${normalized.length} bài, lưu mới ${summary.inserted} bài, AI đã phân tích ${analyzed} bài${remainingPending > 0 ? ` (còn ${remainingPending} bài chờ phân tích)` : ""}.` : `Đã quét tin ${windowLabel} (${scanFromDate} – ${scanToDate}) từ [${sourcesRun.join(", ")}]: thu thập ${normalized.length} bài, lưu mới ${summary.inserted} bài, cập nhật ${summary.updated} bài.`;
			safeRelease = !uncertain;
			return jsonOk({
				fetched: normalized.length,
				inserted: summary.inserted,
				updated: summary.updated,
				deduplicated: summary.deduplicated,
				analyzed,
				...args.runTriage ? { remainingPending } : {},
				sourcesRun,
				warnings,
				errors: warnings,
				message: fetchMessage
			});
		} catch (error) {
			if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Đã hủy thao tác quét tin theo yêu cầu.");
			return jsonError(500, "FETCH_ERROR", error instanceof Error ? error.message : "Quét tin thất bại.");
		} finally {
			if (generation && runtime.scanCoordinator && safeRelease && !req.signal.aborted) try {
				await runtime.scanCoordinator.release(generation);
			} catch (error) {
				runtime.ctx.logger.error("Không thể giải phóng khóa quét:", error);
			}
			else if (generation) runtime.ctx.logger.warn(`Giữ khóa quét generation ${generation}: kết quả chưa chắc chắn.`);
		}
	};
}
function createSocialListeningRoutes(runtime) {
	const handleTregCatalog = async (req) => {
		const platform = new URL(req.url).searchParams.get("platform");
		if (platform !== null && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(platform)) return jsonError(400, "INVALID_PLATFORM", "Nền tảng không hợp lệ.");
		const price = z.object({
			value: z.number().nullish().catch(void 0),
			currency: z.string().nullish().catch(void 0),
			unit: z.string().nullish().catch(void 0),
			per: z.number().nullish().catch(void 0),
			type: z.string().nullish().catch(void 0),
			usd: z.number().nullish().catch(void 0)
		}).nullable().optional();
		const inputField = z.object({
			type: z.string().optional().catch(void 0),
			required: z.boolean().optional().catch(void 0),
			note: z.string().optional().catch(void 0)
		});
		const fields = z.record(z.string(), z.unknown()).transform((data) => Object.fromEntries(Object.entries(data).flatMap(([key, value]) => {
			const parsed = inputField.safeParse(value);
			return parsed.success ? [[key, parsed.data]] : [];
		})));
		const endpoint = z.object({
			id: z.string(),
			name: z.string(),
			provider_display: z.string(),
			summary: z.string().nullable().optional(),
			cost: price,
			input: z.object({
				queryParams: fields.optional(),
				body: fields.optional()
			}).nullable().optional()
		});
		const schema = platform === null ? z.object({ platforms: z.array(z.object({
			slug: z.string(),
			label: z.string(),
			category: z.string(),
			summary: z.string().nullable().optional(),
			capabilities: z.number(),
			endpoints: z.number(),
			providers: z.array(z.string()),
			price_from: price
		})) }) : z.object({
			platform: z.object({
				slug: z.string(),
				label: z.string(),
				category: z.string()
			}),
			capabilities: z.array(z.object({
				id: z.string(),
				description: z.string(),
				endpoints: z.array(endpoint)
			})),
			extended: z.array(endpoint)
		});
		try {
			const url = `https://treg.to/catalog/platforms${platform === null ? "" : `/${platform}`}`;
			const response = await runtime.fetchImpl(url, {
				method: "GET",
				redirect: "error",
				signal: AbortSignal.any([req.signal, AbortSignal.timeout(1e4)])
			});
			if (!response.ok) throw new Error("Catalog unavailable");
			return jsonOk(schema.parse(await response.json()));
		} catch {
			return jsonError(502, "TREG_CATALOG_UNAVAILABLE", "Không thể tải catalog treg. Vui lòng thử lại.");
		}
	};
	const handleOverview = async (req) => {
		const aborted = checkAborted(req.signal);
		if (aborted) return aborted;
		try {
			const parsedQuery = parseOverviewQuery(new URL(req.url));
			if (!parsedQuery.ok) return parsedQuery.response;
			const query = parsedQuery.data;
			const displayLimit = Math.max(1, Math.min(500, query.limit ?? OVERVIEW_DEFAULT_DISPLAY_LIMIT));
			const [allMentions, cases] = await Promise.all([queryEffectiveMentions(runtime, query), runtime.workflow ? runtime.workflow.listCases() : Promise.resolve([])]);
			const abortedAfterLoad = checkAborted(req.signal);
			if (abortedAfterLoad) return abortedAfterLoad;
			const now = /* @__PURE__ */ new Date();
			const last24hFrom = toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 24 * 3600 * 1e3)).iso;
			const prev6dFrom = toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 168 * 3600 * 1e3)).iso;
			const healthFrom = toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - HEALTH_WINDOW_DAYS * 24 * 3600 * 1e3)).iso;
			const nowIso = toVietnamIso(now).iso;
			const [count24h, countPrev6d, health] = await Promise.all([
				runtime.mentionsAsync ? Promise.resolve(runtime.mentionsAsync.countByPublishedWindow(last24hFrom, nowIso)) : Promise.resolve(runtime.repo.countByPublishedWindow(last24hFrom, nowIso)),
				runtime.mentionsAsync ? Promise.resolve(runtime.mentionsAsync.countByPublishedWindow(prev6dFrom, last24hFrom)) : Promise.resolve(runtime.repo.countByPublishedWindow(prev6dFrom, last24hFrom)),
				computeHealthScore(runtime, healthFrom, nowIso)
			]);
			const baselineAvg = Math.max(1, countPrev6d / 6);
			const spikeRatio24h = Number((count24h / baselineAvg).toFixed(2));
			const openHighCrisisCases = cases.filter((c) => c.status !== "resolved" && c.severity >= 2).length;
			let positive = 0;
			let neutral = 0;
			let negative = 0;
			let pending = 0;
			for (const m of allMentions) {
				if (m.sentiment === "positive") positive += 1;
				else if (m.sentiment === "neutral") neutral += 1;
				else if (m.sentiment === "negative") negative += 1;
				if (m.analysisStatus === "pending") pending += 1;
			}
			const displayedMentions = allMentions.slice(0, displayLimit);
			return jsonOk({
				kpis: {
					totalMentions: allMentions.length,
					displayedMentions: displayedMentions.length,
					healthScore: health.score,
					healthAnalyzed: health.analyzed,
					healthTotal: health.total,
					openHighCrisisCases,
					spikeRatio24h,
					positive,
					neutral,
					negative,
					pending
				},
				dateRange: computeDateRange(allMentions, query.dateFrom, query.dateTo),
				dailySeries: buildDailySeries(allMentions),
				clusters: buildClusterSummaries(allMentions, cases),
				mentions: displayedMentions,
				openCasesCount: openHighCrisisCases,
				storageStatus: getStorageStatus(runtime),
				generatedAt: nowIso
			});
		} catch (error) {
			if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Yêu cầu tải tổng quan đã bị hủy.");
			return jsonError(500, "INTERNAL_ERROR", error instanceof Error ? error.message : "Không thể tải dữ liệu tổng quan.");
		}
	};
	const handleFetch = createFetchHandler(runtime);
	const handleOverride = async (req) => {
		const bodyRes = await readJsonBody(req);
		if (!bodyRes.ok) return bodyRes.response;
		const rawBody = bodyRes.value;
		if (rawBody && typeof rawBody === "object" && !Array.isArray(rawBody) && rawBody.action === "delete_mentions") {
			const parsedDelete = deleteMentionsRequestSchema.safeParse(rawBody);
			if (!parsedDelete.success) return jsonError(400, "INVALID_INPUT", "Danh sách bài viết cần xóa không hợp lệ.", formatZodIssues(parsedDelete.error));
			try {
				const aborted = checkAborted(req.signal);
				if (aborted) return aborted;
				const mentionIds = dedupeStrings$3(parsedDelete.data.mentionIds);
				let deletedCount = 0;
				if (runtime.storage) deletedCount = await runtime.storage.deleteMentions(mentionIds);
				else if (runtime.mentionsAsync?.deleteByIds) {
					deletedCount = await runtime.mentionsAsync.deleteByIds(mentionIds);
					if (runtime.workflow?.deleteOverrides) await runtime.workflow.deleteOverrides(mentionIds);
				} else if (runtime.repo.deleteByIds) {
					deletedCount = runtime.repo.deleteByIds(mentionIds);
					if (runtime.workflow?.deleteOverrides) await runtime.workflow.deleteOverrides(mentionIds);
				} else return jsonError(501, "NOT_SUPPORTED", "Backend lưu trữ hiện tại chưa hỗ trợ xóa bài viết.");
				return jsonOk({
					deletedCount,
					mentionIds
				});
			} catch (error) {
				if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Đã hủy thao tác xóa bài viết.");
				return jsonError(500, "DELETE_MENTIONS_ERROR", error instanceof Error ? error.message : "Không thể xóa bài viết.");
			}
		}
		const parsed = overrideRequestSchema.safeParse(rawBody);
		if (!parsed.success) return jsonError(400, "INVALID_INPUT", "Dữ liệu chỉnh sửa nhãn không hợp lệ.", formatZodIssues(parsed.error));
		try {
			const workflow = requireWorkflow(runtime);
			const aborted = checkAborted(req.signal);
			if (aborted) return aborted;
			const data = parsed.data;
			const existing = await workflow.getOverride(data.mentionId);
			const nowIso = toVietnamIso(/* @__PURE__ */ new Date()).iso;
			const merged = {
				...existing ?? {},
				mentionId: data.mentionId,
				...data.isRelevant !== void 0 ? { isRelevant: data.isRelevant } : {},
				...data.isOldRecycled !== void 0 ? { isOldRecycled: data.isOldRecycled } : {},
				...data.sentiment !== void 0 ? { sentiment: data.sentiment } : {},
				...data.crisisLevel !== void 0 ? { crisisLevel: data.crisisLevel } : {},
				...data.topic !== void 0 ? { topic: data.topic } : {},
				...data.summary !== void 0 ? { summary: data.summary } : {},
				...data.socialCareTag !== void 0 ? { socialCareTag: data.socialCareTag } : {},
				...data.handledStatus !== void 0 ? { handledStatus: data.handledStatus } : {},
				...data.note !== void 0 ? { note: data.note } : {},
				userOverridden: data.userOverridden ?? true,
				updatedAt: nowIso
			};
			return jsonOk({ override: await workflow.upsertOverride(merged) });
		} catch (error) {
			if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Đã hủy lưu nhãn chỉnh tay.");
			return jsonError(500, "OVERRIDE_ERROR", error instanceof Error ? error.message : "Không thể lưu nhãn chỉnh tay.");
		}
	};
	const handleCases = async (req) => {
		const aborted = checkAborted(req.signal);
		if (aborted) return aborted;
		try {
			const workflow = requireWorkflow(runtime);
			if (req.method === "GET") {
				const url = new URL(req.url);
				const statusParam = url.searchParams.get("status");
				const minSeverityParam = url.searchParams.get("minSeverity");
				let status;
				let minSeverity;
				if (statusParam !== null) {
					const check = caseStatusSchema.safeParse(statusParam);
					if (!check.success) return jsonError(400, "INVALID_INPUT", "Tham số status không hợp lệ.");
					status = check.data;
				}
				if (minSeverityParam !== null) {
					const check = crisisLevelSchema.safeParse(Number(minSeverityParam));
					if (!check.success) return jsonError(400, "INVALID_INPUT", "Tham số minSeverity phải là số nguyên 0–3.");
					minSeverity = check.data;
				}
				const detailId = url.searchParams.get("caseId")?.trim();
				if (detailId) {
					const found = await workflow.getCase(detailId);
					if (!found) return jsonError(404, "NOT_FOUND", `Không tìm thấy Hồ sơ sự vụ '${detailId}'.`);
					return jsonOk(await describeCase(runtime, found));
				}
				return jsonOk({ cases: await workflow.listCases({
					...status ? { status } : {},
					...minSeverity !== void 0 ? { minSeverity } : {}
				}) });
			}
			const bodyRes = await readJsonBody(req);
			if (!bodyRes.ok) return bodyRes.response;
			const parsed = casesPostSchema.safeParse(bodyRes.value);
			if (!parsed.success) return jsonError(400, "INVALID_INPUT", "Dữ liệu thao tác Hồ sơ sự vụ không hợp lệ.", formatZodIssues(parsed.error));
			const args = parsed.data;
			const nowIso = toVietnamIso(/* @__PURE__ */ new Date()).iso;
			if (args.action === "create") {
				const clusterId = args.clusterId?.trim() || void 0;
				const explicitIds = args.mentionIds ? dedupeStrings$3(args.mentionIds) : [];
				const resolvedMap = /* @__PURE__ */ new Map();
				if (explicitIds.length > 0) {
					const found = runtime.mentionsAsync ? await runtime.mentionsAsync.getByIds(explicitIds) : runtime.repo.getByIds(explicitIds);
					for (const m of found) resolvedMap.set(m.id, m);
				}
				if (clusterId) {
					const queried = runtime.mentionsAsync ? await runtime.mentionsAsync.query({ limit: 200 }) : runtime.repo.query({ limit: 200 });
					for (const m of queried.items) if (m.eventClusterId === clusterId) resolvedMap.set(m.id, m);
				}
				const resolvedMentions = [...resolvedMap.values()];
				if (resolvedMentions.length === 0) return jsonError(400, "INVALID_INPUT", "Hồ sơ sự vụ phải được tạo từ bài đã lưu: chọn ít nhất một bài (mentionIds) hoặc một cụm sự kiện (clusterId) có bài trong kho.");
				const title = args.title?.trim() || resolvedMentions[0]?.title || (clusterId ? `Hồ sơ sự vụ ${clusterId}` : "");
				if (!title) return jsonError(400, "INVALID_INPUT", "Cần cung cấp tiêu đề, clusterId hoặc mentionIds khi tạo Hồ sơ sự vụ.");
				let maxCrisis = Math.max(1, Number(args.severity ?? 1));
				for (const m of resolvedMentions) if (m.crisisLevel > maxCrisis) maxCrisis = m.crisisLevel;
				const checklist = (args.checklist ?? []).map((item, idx) => ({
					id: item.id?.trim() || `chk-${idx + 1}-${randomUUID().slice(0, 6)}`,
					window: item.window.trim(),
					department: item.department.trim(),
					action: item.action.trim(),
					done: item.done ?? false,
					...item.updatedAt ? { updatedAt: item.updatedAt } : {}
				}));
				const newCase = {
					id: `case-${randomUUID().slice(0, 8)}`,
					title,
					...clusterId ? { clusterId } : {},
					mentionIds: dedupeStrings$3(resolvedMentions.map((m) => m.id)),
					status: "new",
					severity: maxCrisis,
					...args.assignee?.trim() ? { assignee: args.assignee.trim() } : {},
					summary: args.summary?.trim() || resolvedMentions[0]?.summary || title,
					...args.notes?.trim() ? { notes: args.notes.trim() } : {},
					checklist,
					drafts: [],
					alertIds: [],
					flow: createFlow(actorFromRequest(req), resolvedMentions.length, nowIso),
					createdAt: nowIso,
					updatedAt: nowIso
				};
				const saved$1 = await workflow.upsertCase(newCase);
				return jsonOk({
					cases: await workflow.listCases(),
					case: saved$1
				}, 201);
			}
			const targetId = (args.id ?? args.caseId)?.trim();
			if (!targetId) return jsonError(400, "INVALID_INPUT", `Thiếu mã Hồ sơ sự vụ (id/caseId) cho hành động '${args.action}'.`);
			if (args.action === "delete") return jsonOk({
				deleted: await workflow.deleteCase(targetId),
				id: targetId,
				cases: await workflow.listCases()
			});
			if (args.action === "flow") return await runFlowOp({
				runtime,
				caseId: targetId,
				actor: actorFromRequest(req),
				nowIso,
				signal: req.signal
			}, args.flow);
			if (args.action === "toggle_checklist") {
				const saved$1 = await updateCaseAtomically(workflow, targetId, (fresh) => {
					let found = false;
					const nextChecklist = fresh.checklist.map((item) => {
						if (item.id !== args.checklistItemId) return item;
						found = true;
						return {
							...item,
							done: args.done !== void 0 ? args.done : !item.done,
							updatedAt: nowIso
						};
					});
					if (!found) throw new CaseFlowError("NOT_FOUND", `Không tìm thấy hạng mục checklist '${args.checklistItemId}'.`);
					return {
						...fresh,
						checklist: nextChecklist,
						updatedAt: nowIso
					};
				});
				if (!saved$1) return jsonError(404, "NOT_FOUND", `Không tìm thấy Hồ sơ sự vụ '${targetId}'.`);
				return jsonOk({
					cases: await workflow.listCases(),
					case: saved$1
				});
			}
			if (args.action === "spread_radar") {
				const existing = await workflow.getCase(targetId);
				if (!existing) return jsonError(404, "NOT_FOUND", `Không tìm thấy Hồ sơ sự vụ '${targetId}'.`);
				const { radar, discoveredMentions } = await runSpreadRadar({
					incidentCase: existing,
					repo: runtime.mentionsAsync ?? runtime.repo,
					fetchImpl: runtime.fetchImpl,
					signal: req.signal
				});
				const abortedAfterRadar = checkAborted(req.signal);
				if (abortedAfterRadar) return abortedAfterRadar;
				const radarDraft = {
					id: `draft-radar-${randomUUID().slice(0, 8)}`,
					kind: "spread_radar",
					createdAt: nowIso,
					data: radar
				};
				const saved$1 = await updateCaseAtomically(workflow, targetId, (fresh) => ({
					...fresh,
					drafts: [...fresh.drafts.filter((d) => d.kind !== "spread_radar"), radarDraft],
					updatedAt: nowIso
				}));
				if (!saved$1) return jsonError(404, "NOT_FOUND", `Hồ sơ sự vụ '${targetId}' đã bị xóa trong lúc quét.`);
				return jsonOk({
					radar,
					discoveredMentions,
					case: saved$1
				});
			}
			if (args.action === "attach_mentions") {
				const now = /* @__PURE__ */ new Date();
				const recordsToUpsert = [];
				const incomingIds = [...args.mentionIds ?? []];
				for (const rawItem of args.mentions ?? []) {
					const fullParsed = mentionRecordSchema.safeParse(rawItem);
					if (fullParsed.success) {
						recordsToUpsert.push(fullParsed.data);
						incomingIds.push(fullParsed.data.id);
					} else {
						const normalized = normalizeMention({
							source: rawItem.source ?? "rss_news",
							channelType: rawItem.channelType ?? rawItem.channel ?? "press",
							publisher: rawItem.publisher ?? rawItem.sourceName ?? "Google News VN",
							publisherTier: rawItem.publisherTier ?? rawItem.tier,
							url: rawItem.url,
							title: rawItem.title,
							content: rawItem.content ?? rawItem.snippet ?? "",
							publishedAtRaw: rawItem.publishedAt ?? rawItem.publishedDate ?? null
						}, now);
						const record = rawItem.id ? {
							...normalized,
							id: rawItem.id
						} : normalized;
						recordsToUpsert.push(record);
						incomingIds.push(record.id);
					}
				}
				if (recordsToUpsert.length > 0) if (runtime.mentionsAsync) await runtime.mentionsAsync.upsertMany(recordsToUpsert);
				else runtime.repo.upsertMany(recordsToUpsert);
				let attachedCount = 0;
				const saved$1 = await updateCaseAtomically(workflow, targetId, (fresh) => {
					const existingIdSet = new Set(fresh.mentionIds);
					const nextMentionIds = dedupeStrings$3([...fresh.mentionIds, ...incomingIds]);
					attachedCount = Math.max(0, nextMentionIds.length - existingIdSet.size);
					const nextIdSet = new Set(nextMentionIds);
					const nextDrafts = fresh.drafts.map((d) => {
						if (d.kind !== "spread_radar") return d;
						const updatedMentions = d.data.matchedMentions.map((m) => nextIdSet.has(m.id) ? {
							...m,
							alreadyLinked: true
						} : m);
						const alreadyLinkedCount = updatedMentions.filter((m) => m.alreadyLinked).length;
						const newlyDiscoveredCount = updatedMentions.length - alreadyLinkedCount;
						return {
							...d,
							data: {
								...d.data,
								alreadyLinkedCount,
								newlyDiscoveredCount,
								matchedMentions: updatedMentions
							}
						};
					});
					return {
						...fresh,
						mentionIds: nextMentionIds,
						drafts: nextDrafts,
						updatedAt: nowIso
					};
				});
				if (!saved$1) return jsonError(404, "NOT_FOUND", `Không tìm thấy Hồ sơ sự vụ '${targetId}'.`);
				return jsonOk({
					case: saved$1,
					attachedCount
				});
			}
			const saved = await updateCaseAtomically(workflow, targetId, (fresh) => {
				const { assignee: _previousAssignee, ...withoutAssignee } = fresh;
				const nextAssignee = args.assignee === void 0 ? fresh.assignee : args.assignee?.trim() || void 0;
				const nextNotes = args.notes !== void 0 ? args.notes.trim() || void 0 : fresh.notes;
				const { notes: _previousNotes, ...base } = withoutAssignee;
				return {
					...base,
					...nextAssignee ? { assignee: nextAssignee } : {},
					...nextNotes ? { notes: nextNotes } : {},
					title: args.title?.trim() || fresh.title,
					status: args.status ?? fresh.status,
					severity: args.severity ?? fresh.severity,
					summary: args.summary !== void 0 ? args.summary.trim() : fresh.summary,
					mentionIds: args.mentionIds !== void 0 ? dedupeStrings$3(args.mentionIds) : fresh.mentionIds,
					checklist: args.checklist !== void 0 ? args.checklist : fresh.checklist,
					updatedAt: nowIso
				};
			});
			if (!saved) return jsonError(404, "NOT_FOUND", `Không tìm thấy Hồ sơ sự vụ '${targetId}'.`);
			return jsonOk({ case: saved });
		} catch (error) {
			if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Đã hủy thao tác Hồ sơ sự vụ.");
			const refused = flowErrorResponse(error);
			if (refused) return refused;
			return jsonError(500, "CASES_ERROR", error instanceof Error ? error.message : "Lỗi xử lý Hồ sơ sự vụ.");
		}
	};
	const handleAiAction = async (req) => {
		const bodyRes = await readJsonBody(req);
		if (!bodyRes.ok) return bodyRes.response;
		const parsed = aiActionRequestSchema.safeParse(bodyRes.value);
		if (!parsed.success) return jsonError(400, "INVALID_INPUT", "Yêu cầu AI Action không hợp lệ.", formatZodIssues(parsed.error));
		const args = parsed.data;
		if (!runtime.actionEngine && !(args.action === "checklist_action" && args.kind === "create_watchlist")) return jsonError(503, "AI_UNAVAILABLE", "Động cơ AI Action Engine chưa được khởi tạo trên GenAI Platform.");
		try {
			const aborted = checkAborted(req.signal);
			if (aborted) return aborted;
			const workflow = runtime.workflow;
			const targetCase = args.caseId && workflow ? await workflow.getCase(args.caseId) : void 0;
			if (args.caseId && !targetCase) return jsonError(404, "NOT_FOUND", `Không tìm thấy Hồ sơ sự vụ '${args.caseId}'.`);
			const existingOverrides = workflow ? await workflow.listOverrides() : [];
			const overrideMap = new Map(existingOverrides.map((o) => [o.mentionId, o]));
			const resolveMentions = async () => {
				const byId = /* @__PURE__ */ new Map();
				const explicitIds = dedupeStrings$3([...args.mentionIds ?? [], ...targetCase && (!args.mentionIds || args.mentionIds.length === 0) ? targetCase.mentionIds : []]);
				if (explicitIds.length > 0) {
					const found = runtime.mentionsAsync ? await runtime.mentionsAsync.getByIds(explicitIds) : runtime.repo.getByIds(explicitIds);
					for (const m of found) byId.set(m.id, applyOverride(m, overrideMap.get(m.id)));
				}
				const clusterId = args.clusterId?.trim() || targetCase?.clusterId;
				if (clusterId && byId.size === 0) {
					const queried = runtime.mentionsAsync ? await runtime.mentionsAsync.query({ limit: 200 }) : runtime.repo.query({ limit: 200 });
					for (const m of queried.items) if (m.eventClusterId === clusterId) byId.set(m.id, applyOverride(m, overrideMap.get(m.id)));
				}
				return [...byId.values()];
			};
			const modelLabel = runtime.actionEngine?.getCurrentModelLabel();
			const nowIso = toVietnamIso(/* @__PURE__ */ new Date()).iso;
			if (args.action === "checklist_action") {
				if (!args.caseId || !args.checklistItemId || !args.kind) return jsonError(400, "INVALID_INPUT", "Yêu cầu checklist_action cần đủ caseId, checklistItemId và kind.");
				if (!targetCase || !workflow) return jsonError(404, "NOT_FOUND", `Không tìm thấy Hồ sơ sự vụ '${args.caseId}'.`);
				const checklistItem = targetCase.checklist.find((item) => item.id === args.checklistItemId);
				if (!checklistItem) return jsonError(404, "NOT_FOUND", `Không tìm thấy hạng mục checklist '${args.checklistItemId}'.`);
				const linkedMentions = await resolveMentions();
				const draftId$1 = `draft-chk-${randomUUID().slice(0, 8)}`;
				let checklistOutput;
				if (args.kind === "create_watchlist") {
					const extracted = extractCaseKeywords(targetCase, linkedMentions);
					const keywords = extracted.watchlistKeywords.length > 0 ? extracted.watchlistKeywords : extracted.displayKeywords.length > 0 ? extracted.displayKeywords : [targetCase.title.trim().slice(0, 60)];
					const shortId = targetCase.id.replace(/^case-/, "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12) || randomUUID().slice(0, 8);
					const shortTitle = targetCase.title.trim().length > 48 ? `${targetCase.title.trim().slice(0, 47)}…` : targetCase.title.trim();
					const wlRecord = {
						id: `case-wl-${shortId}`,
						name: `Bám sát: ${shortTitle}`,
						keywords,
						excludeKeywords: [],
						sources: ["rss_news"],
						enabled: true,
						crisisNegativeRatio: .35,
						crisisSpikeMultiplier: 2
					};
					await workflow.upsertWatchlist(wlRecord);
					let fetchedCount = 0;
					let insertedCount = 0;
					const rssAdapter = runtime.adapters.rss_news;
					if (rssAdapter) try {
						const fetchRes = await rssAdapter.fetch({
							keywords,
							excludeKeywords: [],
							sinceHours: 168,
							limit: 30,
							signal: req.signal
						});
						const now = /* @__PURE__ */ new Date();
						const normalized = fetchRes.items.map((raw) => normalizeMention(raw, now));
						fetchedCount = normalized.length;
						if (normalized.length > 0) insertedCount = (runtime.mentionsAsync ? await runtime.mentionsAsync.upsertMany(normalized) : runtime.repo.upsertMany(normalized)).inserted;
					} catch (err) {
						if (isAbortError(err, req.signal)) return jsonError(499, "ABORTED", "Đã hủy thao tác tạo Watchlist bám sát sự vụ.");
					}
					const copyText = [
						`Watchlist bám sát sự vụ: ${wlRecord.name}`,
						`Mã Watchlist: ${wlRecord.id}`,
						`Từ khóa theo dõi: ${keywords.join(", ")}`,
						`Kết quả quét tức thì: ${fetchedCount} bài quét được (${insertedCount} bài mới lưu kho).`
					].join("\n");
					checklistOutput = {
						kind: "create_watchlist",
						checklistItemId: checklistItem.id,
						dept: checklistItem.department,
						title: `Đã kích hoạt Watchlist: ${wlRecord.name}`,
						summary: `Đã tạo bộ từ khóa bám sát (${keywords.length} từ khóa) và quét nhanh ${fetchedCount} bài báo chí.`,
						contentMarkdown: copyText,
						copyText,
						watchlistCreated: {
							id: wlRecord.id,
							name: wlRecord.name,
							keywords,
							fetchedCount,
							insertedCount
						},
						generatedAt: nowIso
					};
				} else {
					const latestCrisisDraft = [...targetCase.drafts].reverse().find((d) => d.kind === "crisis_pack");
					const holdingStatement = latestCrisisDraft && latestCrisisDraft.kind === "crisis_pack" ? latestCrisisDraft.data.holdingStatement : void 0;
					checklistOutput = await runtime.actionEngine.generateChecklistAction({
						incidentCase: targetCase,
						checklistItem,
						kind: args.kind,
						linkedMentions,
						holdingStatement,
						signal: req.signal
					});
					const abortedAfterGen$1 = checkAborted(req.signal);
					if (abortedAfterGen$1) return abortedAfterGen$1;
				}
				const draft$1 = {
					id: draftId$1,
					kind: "checklist_action",
					checklistItemId: checklistItem.id,
					createdAt: nowIso,
					...args.kind !== "create_watchlist" && modelLabel ? { model: modelLabel } : {},
					data: checklistOutput
				};
				const updatedCase = await updateCaseAtomically(workflow, targetCase.id, (fresh) => ({
					...fresh,
					drafts: [...fresh.drafts.filter((d) => !(d.kind === "checklist_action" && (d.checklistItemId === checklistItem.id || d.data.checklistItemId === checklistItem.id))), draft$1],
					updatedAt: nowIso
				}));
				if (!updatedCase) return jsonError(404, "NOT_FOUND", `Hồ sơ sự vụ '${targetCase.id}' đã bị xóa trong lúc AI xử lý.`);
				return jsonOk({
					action: "checklist_action",
					...args.kind !== "create_watchlist" && modelLabel ? { model: modelLabel } : {},
					draft: draft$1,
					checklistOutput,
					case: updatedCase,
					savedToCaseId: updatedCase.id
				});
			}
			if (!runtime.actionEngine) return jsonError(503, "AI_UNAVAILABLE", "Động cơ AI Action Engine chưa được khởi tạo trên GenAI Platform.");
			if (args.action === "triage_batch") {
				const requestedBatchSize = Math.max(1, Math.min(args.maxBatchSize ?? DEFAULT_TRIAGE_BATCH_SIZE, MAX_TRIAGE_BATCH_SIZE));
				let candidates = await resolveMentions();
				if (candidates.length === 0) candidates = (await queryEffectivePendingMentions(runtime, requestedBatchSize)).items;
				const triageBatch = await runtime.actionEngine.triageBatch({
					mentions: candidates,
					existingOverrides,
					watchlistContext: args.customContext,
					maxBatchSize: requestedBatchSize,
					signal: req.signal
				});
				const abortedAfterTriage = checkAborted(req.signal);
				if (abortedAfterTriage) return abortedAfterTriage;
				if (triageBatch.items.length > 0) await persistTriageItems(runtime, triageBatch.items, overrideMap, nowIso);
				const pendingAfter = await queryEffectivePendingMentions(runtime, 0);
				return jsonOk({
					action: "triage_batch",
					...modelLabel ? { model: modelLabel } : {},
					triageBatch: {
						...triageBatch,
						remainingPending: pendingAfter.totalPending
					}
				});
			}
			const mentions = await resolveMentions();
			const resolvedTitle = targetCase?.title || mentions[0]?.title || "Sự vụ truyền thông Phú Quốc & APEC";
			const draftId = `draft-${randomUUID().slice(0, 8)}`;
			if (args.action === "crisis_pack") {
				const crisisPack = await runtime.actionEngine.generateCrisisPack({
					incidentTitle: resolvedTitle,
					mentions,
					caseContext: args.customContext,
					signal: req.signal
				});
				const abortedAfterGen$1 = checkAborted(req.signal);
				if (abortedAfterGen$1) return abortedAfterGen$1;
				const draft$1 = {
					id: draftId,
					kind: "crisis_pack",
					createdAt: nowIso,
					...modelLabel ? { model: modelLabel } : {},
					data: crisisPack
				};
				let savedToCaseId$1;
				if (args.saveToCase && targetCase && workflow) {
					const saved = await updateCaseAtomically(workflow, targetCase.id, (fresh) => {
						const nextChecklist = fresh.checklist.length > 0 ? fresh.checklist : crisisPack.checklist.map((item, idx) => ({
							id: `chk-${idx + 1}-${randomUUID().slice(0, 6)}`,
							window: item.window,
							department: item.department,
							action: item.action,
							done: item.done ?? false
						}));
						return {
							...fresh,
							checklist: nextChecklist,
							drafts: [...fresh.drafts, draft$1],
							updatedAt: nowIso
						};
					});
					if (saved) savedToCaseId$1 = saved.id;
				}
				return jsonOk({
					action: "crisis_pack",
					...modelLabel ? { model: modelLabel } : {},
					draft: draft$1,
					crisisPack,
					...savedToCaseId$1 ? { savedToCaseId: savedToCaseId$1 } : {}
				});
			}
			if (args.action === "social_care_reply") {
				const primary = mentions[0];
				if (!primary) return jsonError(400, "INVALID_INPUT", "Cần cung cấp ít nhất 1 bài viết nguồn (mentionIds hoặc clusterId) để soạn phản hồi Social Care.");
				const channel = args.channel ?? "facebook";
				const socialCareReply = await runtime.actionEngine.generateSocialCareReply({
					mention: primary,
					channel,
					brandTone: args.customContext,
					signal: req.signal
				});
				const abortedAfterGen$1 = checkAborted(req.signal);
				if (abortedAfterGen$1) return abortedAfterGen$1;
				const draft$1 = {
					id: draftId,
					kind: "social_care_reply",
					channel,
					createdAt: nowIso,
					...modelLabel ? { model: modelLabel } : {},
					data: socialCareReply
				};
				let savedToCaseId$1;
				if (args.saveToCase && targetCase && workflow) {
					const saved = await updateCaseAtomically(workflow, targetCase.id, (fresh) => ({
						...fresh,
						drafts: [...fresh.drafts, draft$1],
						updatedAt: nowIso
					}));
					if (saved) savedToCaseId$1 = saved.id;
				}
				return jsonOk({
					action: "social_care_reply",
					...modelLabel ? { model: modelLabel } : {},
					draft: draft$1,
					socialCareReply,
					...savedToCaseId$1 ? { savedToCaseId: savedToCaseId$1 } : {}
				});
			}
			const opportunityBrief = await runtime.actionEngine.generateOpportunityBrief({
				title: resolvedTitle,
				mentions,
				focusTopic: args.customContext,
				signal: req.signal
			});
			const abortedAfterGen = checkAborted(req.signal);
			if (abortedAfterGen) return abortedAfterGen;
			const draft = {
				id: draftId,
				kind: "opportunity_brief",
				createdAt: nowIso,
				...modelLabel ? { model: modelLabel } : {},
				data: opportunityBrief
			};
			let savedToCaseId;
			if (args.saveToCase && targetCase && workflow) {
				const saved = await updateCaseAtomically(workflow, targetCase.id, (fresh) => ({
					...fresh,
					drafts: [...fresh.drafts, draft],
					updatedAt: nowIso
				}));
				if (saved) savedToCaseId = saved.id;
			}
			return jsonOk({
				action: "opportunity_brief",
				...modelLabel ? { model: modelLabel } : {},
				draft,
				opportunityBrief,
				...savedToCaseId ? { savedToCaseId } : {}
			});
		} catch (error) {
			if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Đã hủy yêu cầu phân tích AI giữa chừng.");
			if (error instanceof ActionEngineError) return jsonError(error.code === "LLM_UNAVAILABLE" || error.code === "MODEL_UNAVAILABLE" ? 503 : error.code === "LLM_TIMEOUT" ? 504 : 502, error.code, error.message);
			return jsonError(500, "AI_ACTION_ERROR", error instanceof Error ? error.message : "Lỗi khi thực thi AI Action.");
		}
	};
	const handleReport = async (req) => {
		const aborted = checkAborted(req.signal);
		if (aborted) return aborted;
		try {
			const now = /* @__PURE__ */ new Date();
			let dateFrom;
			let dateTo;
			let channelType = "press";
			let includeUnanalyzed = false;
			let saveDigest = false;
			let customTitle;
			if (req.method === "GET") {
				const url = new URL(req.url);
				const df = url.searchParams.get("dateFrom");
				const dt = url.searchParams.get("dateTo");
				const ch = url.searchParams.get("channelType");
				const inc = parseBoolParam(url.searchParams.get("includeUnanalyzed"));
				if (df !== null && !ISO_DATE_RE$2.test(df)) return jsonError(400, "INVALID_INPUT", "Tham số dateFrom phải có định dạng YYYY-MM-DD.");
				if (dt !== null && !ISO_DATE_RE$2.test(dt)) return jsonError(400, "INVALID_INPUT", "Tham số dateTo phải có định dạng YYYY-MM-DD.");
				if (ch !== null && ch !== "press" && ch !== "social" && ch !== "all") return jsonError(400, "INVALID_INPUT", "Tham số channelType phải là press, social hoặc all.");
				if (inc === "invalid") return jsonError(400, "INVALID_INPUT", "Tham số includeUnanalyzed phải là true/false.");
				dateTo = dt ?? toVietnamIso(now).date;
				dateFrom = df ?? toVietnamIso(/* @__PURE__ */ new Date(now.getTime() - 144 * 3600 * 1e3)).date;
				channelType = ch ?? "press";
				includeUnanalyzed = inc ?? false;
			} else {
				const bodyRes = await readJsonBody(req);
				if (!bodyRes.ok) return bodyRes.response;
				const parsed = reportPostSchema.safeParse(bodyRes.value);
				if (!parsed.success) return jsonError(400, "INVALID_INPUT", "Tham số tạo báo cáo không hợp lệ.", formatZodIssues(parsed.error));
				dateFrom = parsed.data.dateFrom;
				dateTo = parsed.data.dateTo;
				channelType = parsed.data.channelType ?? "press";
				includeUnanalyzed = parsed.data.includeUnanalyzed ?? false;
				saveDigest = parsed.data.saveDigest ?? true;
				customTitle = parsed.data.title;
			}
			let report;
			if (runtime.storage) report = await runtime.storage.getEffectiveDailyPressReport({
				dateFrom,
				dateTo,
				channelType,
				includeUnanalyzed
			});
			else {
				const base = runtime.mentionsAsync ? await runtime.mentionsAsync.query({
					dateFrom,
					dateTo,
					channelType: channelType === "all" ? void 0 : channelType,
					limit: 200
				}) : runtime.repo.query({
					dateFrom,
					dateTo,
					channelType: channelType === "all" ? void 0 : channelType,
					limit: 200
				});
				const overrides = runtime.workflow ? await runtime.workflow.listOverrides() : [];
				const overrideMap = new Map(overrides.map((o) => [o.mentionId, o]));
				report = buildDailyPressReportFromMentions(base.items.map((m) => applyOverride(m, overrideMap.get(m.id))), {
					dateFrom,
					dateTo,
					channelType,
					includeUnanalyzed
				});
			}
			const markdown = renderReportMarkdown(report);
			const html = renderReportHtml(report);
			let savedDigest;
			if (req.method === "POST" && saveDigest && runtime.workflow) {
				const digest = {
					id: `digest-${randomUUID().slice(0, 8)}`,
					title: customTitle ?? formatIsoDatesInText(`Báo cáo Lãnh đạo (${dateFrom} → ${dateTo})`),
					dateFrom,
					dateTo,
					generatedAt: toVietnamIso(now).iso,
					totalArticles: report.totals.totalArticles,
					markdown,
					html,
					reportMeta: {
						channelType,
						metricSources: report.totals.metricSources,
						tier1Count: report.totals.tier1Count,
						tier2Count: report.totals.tier2Count,
						tier3Count: report.totals.tier3Count
					}
				};
				savedDigest = await runtime.workflow.saveDigest(digest);
			}
			const digests = runtime.workflow ? await runtime.workflow.listDigests(20) : [];
			return jsonOk({
				dateFrom: report.dateFrom,
				dateTo: report.dateTo,
				channelType,
				totals: report.totals,
				byDate: report.byDate,
				topClusters: report.topClusters,
				dateUncertainExcluded: report.totals.dateUncertainExcluded ?? 0,
				markdown,
				html,
				digests,
				...savedDigest ? { savedDigest } : {}
			});
		} catch (error) {
			if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Đã hủy tổng hợp báo cáo.");
			return jsonError(500, "REPORT_ERROR", error instanceof Error ? error.message : "Không thể tổng hợp báo cáo.");
		}
	};
	const handleWatchlists = async (req) => {
		const aborted = checkAborted(req.signal);
		if (aborted) return aborted;
		try {
			const workflow = runtime.workflow;
			if (req.method === "GET") return jsonOk({
				watchlists: workflow ? await workflow.listWatchlists() : runtime.watchlists.listWatchlists(),
				enabledSources: getEnabledSources(runtime)
			});
			const bodyRes = await readJsonBody(req);
			if (!bodyRes.ok) return bodyRes.response;
			const parsed = watchlistsPostSchema.safeParse(bodyRes.value);
			if (!parsed.success) return jsonError(400, "INVALID_INPUT", "Dữ liệu cấu hình Watchlist không hợp lệ.", formatZodIssues(parsed.error));
			const args = parsed.data;
			if (args.action === "upsert") if (workflow) await workflow.upsertWatchlist(args.watchlist);
			else await runtime.watchlists.upsertWatchlist(args.watchlist);
			else if (args.action === "delete") {
				const id = (args.id ?? args.watchlistId)?.trim();
				if (!id) return jsonError(400, "INVALID_INPUT", "Thiếu id Watchlist cần xóa.");
				if (workflow) await workflow.deleteWatchlist(id);
				else await runtime.watchlists.deleteWatchlist(id);
			} else runtime.enabledSources = [...new Set(args.enabledSources)];
			return jsonOk({
				watchlists: workflow ? await workflow.listWatchlists() : runtime.watchlists.listWatchlists(),
				enabledSources: getEnabledSources(runtime)
			});
		} catch (error) {
			if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Đã hủy thao tác Watchlist.");
			return jsonError(500, "WATCHLIST_ERROR", error instanceof Error ? error.message : "Lỗi cập nhật Watchlist.");
		}
	};
	const handleAlert = async (req) => {
		const aborted = checkAborted(req.signal);
		if (aborted) return aborted;
		try {
			const workflow = runtime.workflow;
			const listAlerts = async () => workflow ? await workflow.listAlerts() : runtime.watchlists.listAlerts();
			if (req.method === "GET") {
				const alerts$1 = await listAlerts();
				const unreadCount = alerts$1.filter((a) => !a.readAt).length;
				return jsonOk({
					alerts: alerts$1,
					unreadCount
				});
			}
			const bodyRes = await readJsonBody(req);
			if (!bodyRes.ok) return bodyRes.response;
			const parsed = alertPostSchema.safeParse(bodyRes.value);
			if (!parsed.success) return jsonError(400, "INVALID_INPUT", "Dữ liệu cảnh báo không hợp lệ.", formatZodIssues(parsed.error));
			const args = parsed.data;
			if (args.action === "mark_read") {
				if (workflow) await workflow.markAlertRead(args.alertId);
				const alerts$1 = await listAlerts();
				const unreadCount = alerts$1.filter((a) => !a.readAt).length;
				return jsonOk({
					alerts: alerts$1,
					unreadCount
				});
			}
			const vn = toVietnamIso(/* @__PURE__ */ new Date());
			const level = args.level;
			const title = args.title.trim();
			const summary = args.summary.trim();
			const mentionIds = args.mentionIds ? dedupeStrings$3(args.mentionIds) : [];
			const mentions = mentionIds.length > 0 ? runtime.mentionsAsync ? await runtime.mentionsAsync.getByIds(mentionIds) : runtime.repo.getByIds(mentionIds) : [];
			const clusterId = args.clusterId?.trim() || mentions[0]?.eventClusterId || createHash("sha256").update(title.toLowerCase()).digest("hex").slice(0, 10);
			const dedupKey = buildAlertDedupKey(clusterId, level, vn.date);
			const webhookUrl = await resolveCredentialRef(runtime.ctx, credentialRef(runtime.config.webhookUrlEnv));
			const abortedAfterCred = checkAborted(req.signal);
			if (abortedAfterCred) return abortedAfterCred;
			const headline = `[${level === 3 ? "KHẨN CẤP (CẤP 3)" : level === 2 ? "CẢNH BÁO SỚM (CẤP 2)" : "LƯU Ý (CẤP 1)"}] ${title}`;
			const topLinks = mentions.slice(0, 5).map((m) => `- ${m.title} (${m.publisher}): ${m.url}`).join("\n");
			const formattedText = formatIsoDatesInText([
				headline,
				`Thời gian: ${vn.iso}`,
				`Tóm tắt: ${summary}`,
				args.recommendedAction ? `Đề xuất xử lý: ${args.recommendedAction}` : "",
				topLinks ? `Nguồn tiêu biểu:\n${topLinks}` : ""
			].filter(Boolean).join("\n"));
			const alertId = `alt-${randomUUID().slice(0, 8)}`;
			const existingAlerts = await listAlerts();
			if (args.dryRun) return jsonOk({
				alerts: existingAlerts,
				unreadCount: existingAlerts.filter((a) => !a.readAt).length,
				alertId,
				status: "dry_run",
				preview: formattedText,
				webhookSent: false,
				webhookConfigured: Boolean(webhookUrl),
				message: "Đã tạo bản xem trước cảnh báo (chế độ chạy thử, chưa gửi thật)."
			});
			const blocking = existingAlerts.find((a) => a.clusterId === clusterId && a.sentAt.startsWith(vn.date) && a.level >= level && (!webhookUrl || a.channel === "webhook" || a.channel === "in_app+webhook"));
			if (blocking) return jsonOk({
				alerts: existingAlerts,
				unreadCount: existingAlerts.filter((a) => !a.readAt).length,
				alertId: blocking.alertId,
				status: "duplicate_suppressed",
				webhookSent: false,
				message: `Sự vụ (${clusterId}) đã được cảnh báo lúc ${formatIsoDatesInText(blocking.sentAt)}; đã chặn gửi trùng.`
			});
			let webhookSent = false;
			let webhookWarning = "";
			if (webhookUrl) {
				await assertSafePublicUrl(webhookUrl, false, { skipDnsLookup: runtime.fetchImpl !== fetch });
				const timeoutController = new AbortController();
				const timer = setTimeout(() => timeoutController.abort(), WEBHOOK_TIMEOUT_MS);
				const combinedSignal = AbortSignal.any([req.signal, timeoutController.signal]);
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
					if (res.ok) webhookSent = true;
					else webhookWarning = ` Webhook trả về HTTP ${res.status}.`;
				} catch (error) {
					if (isAbortError(error, req.signal) && !timeoutController.signal.aborted) return jsonError(499, "ABORTED", "Đã hủy gửi cảnh báo Webhook.");
					webhookWarning = timeoutController.signal.aborted ? ` Gửi webhook quá thời gian chờ (${WEBHOOK_TIMEOUT_MS / 1e3}s).` : ` Gửi webhook thất bại: ${error instanceof Error ? error.message : String(error)}.`;
				} finally {
					clearTimeout(timer);
				}
			}
			const channel = webhookSent ? "in_app+webhook" : "in_app";
			const record = {
				alertId,
				clusterId,
				level,
				title,
				summary,
				sentAt: vn.iso,
				channel,
				dedupKey,
				mentionIds
			};
			if (workflow) {
				await workflow.recordAlert(record);
				if (args.caseId) await logCaseAlert(runtime, args.caseId, {
					alertId,
					level: args.level,
					webhookSent
				}, actorFromRequest(req), vn.iso);
			} else await runtime.watchlists.recordAlert(record);
			const alerts = await listAlerts();
			return jsonOk({
				alerts,
				unreadCount: alerts.filter((a) => !a.readAt).length,
				alertId,
				status: "sent",
				webhookSent,
				message: webhookSent ? "Đã ghi nhận cảnh báo trên GenAI Platform và gửi Webhook thành công." : `Đã ghi nhận cảnh báo trên GenAI Platform.${webhookUrl ? webhookWarning : " (Chưa cấu hình CRISIS_WEBHOOK_URL.)"}`
			});
		} catch (error) {
			if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Đã hủy thao tác cảnh báo.");
			return jsonError(400, "ALERT_ERROR", error instanceof Error ? error.message : "Lỗi xử lý cảnh báo.");
		}
	};
	const handleBackup = async (req) => {
		const aborted = checkAborted(req.signal);
		if (aborted) return aborted;
		try {
			if (req.method === "GET") {
				if (runtime.storage) return jsonOk(await runtime.storage.exportBackup());
				const workflow = requireWorkflow(runtime);
				const [watchlists, cases, overrides, digests, mentionRes] = await Promise.all([
					workflow.listWatchlists(),
					workflow.listCases(),
					workflow.listOverrides(),
					workflow.listDigests(100),
					runtime.mentionsAsync ? runtime.mentionsAsync.query({ limit: 200 }) : Promise.resolve(runtime.repo.query({ limit: 200 }))
				]);
				return jsonOk(backupBundleSchema.parse({
					version: 2,
					exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
					sourceBackend: getStorageStatus(runtime).mode,
					watchlists,
					cases,
					overrides,
					mentions: mentionRes.items,
					digests
				}));
			}
			const bodyRes = await readJsonBody(req);
			if (!bodyRes.ok) return bodyRes.response;
			const parsed = backupBundleSchema.safeParse(bodyRes.value);
			if (!parsed.success) return jsonError(400, "INVALID_INPUT", "Tệp sao lưu JSON không đúng định dạng BackupBundle v2.", formatZodIssues(parsed.error));
			if (!runtime.storage) return jsonError(503, "STORAGE_UNAVAILABLE", "Dịch vụ sao lưu lai chưa được khởi tạo.");
			const summary = await runtime.storage.importBackup(parsed.data);
			return jsonOk({
				imported: {
					watchlists: summary.watchlists.restored,
					cases: summary.cases.restored,
					overrides: summary.overrides.restored,
					mentions: summary.mentions.inserted + summary.mentions.updated,
					digests: summary.digests.restored
				},
				summary,
				message: `Đã khôi phục thành công ${summary.totalRestored} mục (bỏ qua ${summary.totalSkipped} mục đã tồn tại).`
			});
		} catch (error) {
			if (isAbortError(error, req.signal)) return jsonError(499, "ABORTED", "Đã hủy thao tác sao lưu/khôi phục.");
			return jsonError(500, "BACKUP_ERROR", error instanceof Error ? error.message : "Lỗi sao lưu/khôi phục dữ liệu.");
		}
	};
	return [
		{
			path: "/api/social-listening/treg-catalog",
			methods: ["GET"],
			requestBody: "buffered",
			fetch: handleTregCatalog
		},
		{
			path: "/api/social-listening/overview",
			methods: ["GET"],
			requestBody: "buffered",
			fetch: handleOverview
		},
		{
			path: "/api/social-listening/fetch",
			methods: ["POST"],
			requestBody: "buffered",
			fetch: (req) => handleFetch(req)
		},
		{
			path: "/api/social-listening/override",
			methods: ["POST"],
			requestBody: "buffered",
			fetch: handleOverride
		},
		{
			path: "/api/social-listening/cases",
			methods: ["GET", "POST"],
			requestBody: "buffered",
			fetch: handleCases
		},
		{
			path: "/api/social-listening/ai-action",
			methods: ["POST"],
			requestBody: "buffered",
			fetch: handleAiAction
		},
		{
			path: "/api/social-listening/report",
			methods: ["GET", "POST"],
			requestBody: "buffered",
			fetch: handleReport
		},
		{
			path: "/api/social-listening/watchlists",
			methods: ["GET", "POST"],
			requestBody: "buffered",
			fetch: handleWatchlists
		},
		{
			path: "/api/social-listening/alert",
			methods: ["GET", "POST"],
			requestBody: "buffered",
			fetch: handleAlert
		},
		{
			path: "/api/social-listening/backup",
			methods: ["GET", "POST"],
			requestBody: "buffered",
			fetch: handleBackup
		}
	];
}
function registerSocialListeningRoutes(connCtx, runtime) {
	const disposers = createSocialListeningRoutes(runtime).map((route) => connCtx.connection.fetch.register(route));
	const disposeAll = async () => {
		await Promise.all(disposers.map((dispose) => Promise.resolve(dispose?.())));
	};
	if (typeof connCtx.effect === "function") connCtx.effect(() => disposeAll, "gaip-social-listening: host api routes");
	return disposeAll;
}

//#endregion
//#region src/routing-prompt.ts
const ROUTING_PROMPT_SECTION_NAME = "gaip-social-listening:routing";
const DEFAULT_PERSONA_SUFFIX_ORDER = 10200;
const ROUTING_SECTION_ORDER_OFFSET = 10;
const LISTENING_ROUTING_PROMPT = [
	"## Sun Group News, Press & Social Listening Tool Routing (Lắng nghe dư luận)",
	"- Whenever the user asks about today's/latest news, daily press briefings, media/social coverage, public sentiment, or crisis monitoring regarding Sun Group — including Sun Group corporate (Tập đoàn), Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027, or any Sun Group brand, project, or event — prioritize `@sungroup/gaip-social-listening` (`listening_*`) tools.",
	"- Tool selection:",
	"  1. Call `listening_quick_brief` FIRST for ad-hoc queries such as \"hôm nay có thông tin/tin tức gì mới về Sun Group...\", \"tin mới nhất về Sun World / Phú Quốc / APEC\", or quick sentiment/crisis checks (runs live fetch + clustering + merged brief in 1 step).",
	"  2. Call `listening_daily_press_report` for structured daily/weekly/periodic leadership press reports grouped by original publication date (`+07:00`).",
	"  3. Call `listening_query_mentions` to filter or search already-stored mentions by date, channel, sentiment, crisis level, topic, or keywords.",
	"  4. Use `listening_fetch_mentions`, `listening_enrich_article`, `listening_save_analysis`, `listening_send_alert`, `listening_generate_action`, or `listening_manage_case` only when deep multi-step triage, full-text enrichment, alert dispatch, or action drafting is needed.",
	"- Overlap resolution:",
	"  - Do NOT call `radar_*` (`@sungroup/social-crisis-radar` / \"Radar dư luận\") unless the user explicitly asks by name to use \"Radar dư luận\".",
	"  - Use `web_search` only as a secondary supplement AFTER `listening_*` if additional external context is still needed.",
	"- In user-facing replies, format dates as Vietnamese `dd/MM/yyyy` and refer to this capability as \"Lắng nghe dư luận\"."
].join("\n");
/**
* Resolve the section order right after `DEPLOYMENT_PERSONA_SUFFIX`, with a safe
* numeric fallback when `getSectionOrder` is unavailable or returns a non-finite value.
*/
function resolveRoutingSectionOrder(systemPrompt) {
	const rawOrder = typeof systemPrompt.getSectionOrder === "function" ? systemPrompt.getSectionOrder("DEPLOYMENT_PERSONA_SUFFIX") : void 0;
	return (typeof rawOrder === "number" && Number.isFinite(rawOrder) ? rawOrder : DEFAULT_PERSONA_SUFFIX_ORDER) + ROUTING_SECTION_ORDER_OFFSET;
}
/**
* Register the Sun Group social-listening routing section on an injected `systemPrompt` context.
* Disposal is owned by the scoped Cordis fiber so plugin disable/reload retires the section cleanly.
*/
function registerListeningRoutingPrompt(subCtx) {
	const sp = subCtx.systemPrompt;
	if (!sp || typeof sp.section !== "function") return void 0;
	const dispose = sp.section({
		name: ROUTING_PROMPT_SECTION_NAME,
		order: resolveRoutingSectionOrder(sp),
		interpolate: false,
		text: LISTENING_ROUTING_PROMPT
	});
	if (typeof dispose === "function" && typeof subCtx.effect === "function") subCtx.effect(() => dispose, "gaip-social-listening: routing prompt");
	return typeof dispose === "function" ? dispose : void 0;
}

//#endregion
//#region src/scheduler/hourly-scan.ts
/** Start hourly scans against the same handler used by the dashboard. */
function startHourlyScan(runtime, options = {}) {
	if (!runtime.scanCoordinator) return;
	let reconfigure = () => {};
	runtime.ctx.on("loader/volatile-update", () => reconfigure());
	runtime.ctx.effect(() => {
		let controller = new AbortController();
		let timer;
		let enabled;
		let minutes;
		let running = false;
		let lastSlot = "";
		const tick = async (active) => {
			if (running || active.signal.aborted) return;
			running = true;
			try {
				const intervalMs = (minutes ?? 1) * 6e4;
				const timestamp = (options.now?.() ?? /* @__PURE__ */ new Date()).getTime();
				const slot = `${minutes}m-${new Date(Math.floor(timestamp / intervalMs) * intervalMs).toISOString()}`;
				if (slot === lastSlot) return;
				console.info(`Quét tin tự động bắt đầu: mốc ${slot}, chu kỳ ${minutes} phút`);
				const request = new Request("http://localhost/api/social-listening/fetch", {
					method: "POST",
					headers: { "content-type": "application/json" },
					body: JSON.stringify({
						sinceHours: 6,
						runTriage: false
					}),
					signal: active.signal
				});
				const response = await createFetchHandler(runtime)(request, slot);
				if (!response.ok) console.warn(`Quét tin tự động thất bại: HTTP ${response.status} ${await response.text()}`);
				else {
					lastSlot = slot;
					console.info(`Quét tin tự động mốc ${slot}: ${await response.text()}`);
				}
			} catch (error) {
				if (!active.signal.aborted) console.error("Quét tin tự động thất bại:", error);
			} finally {
				running = false;
			}
		};
		const configure = () => {
			const pollEnabled = runtime.config.enableBackgroundPoller;
			const pollMinutes = runtime.config.pollIntervalMinutes;
			const nextEnabled = typeof pollEnabled === "boolean" ? pollEnabled : pollEnabled.get();
			const nextMinutes = typeof pollMinutes === "number" ? pollMinutes : pollMinutes.get();
			if (nextEnabled === enabled && nextMinutes === minutes) return;
			if (timer) clearInterval(timer);
			controller.abort();
			controller = new AbortController();
			enabled = nextEnabled;
			minutes = nextMinutes;
			if (!enabled) return;
			const active = controller;
			console.info(`Quét tin tự động đã bật: chu kỳ ${minutes} phút`);
			timer = setInterval(() => {
				tick(active);
			}, options.intervalMs ?? minutes * 6e4);
			timer.unref();
		};
		reconfigure = configure;
		configure();
		return () => {
			reconfigure = () => {};
			controller.abort();
			if (timer) clearInterval(timer);
		};
	}, "gaip-social-listening: hourly scan");
}

//#endregion
//#region src/scheduler/scan-coordinator.ts
/** Coordinates scan ownership and claimed scan slots in GCS. */
var ScanCoordinator = class {
	tokens = new AccessTokenProvider();
	constructor(bucket, fetchImpl = fetch) {
		this.bucket = bucket;
		this.fetchImpl = fetchImpl;
	}
	async request(path, init) {
		const token = await this.tokens.getAccessToken();
		if (!token) throw new Error("Không thể lấy thông tin xác thực GCS cho khóa quét.");
		return this.fetchImpl(`https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(this.bucket)}/${path}`, {
			...init,
			headers: {
				...init.headers,
				authorization: `Bearer ${token}`
			}
		});
	}
	async create(name$1, value) {
		const token = await this.tokens.getAccessToken();
		if (!token) throw new Error("Không thể lấy thông tin xác thực GCS cho khóa quét.");
		const response = await this.fetchImpl(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(this.bucket)}/o?uploadType=media&ifGenerationMatch=0&name=${encodeURIComponent(name$1)}`, {
			method: "POST",
			headers: {
				authorization: `Bearer ${token}`,
				"content-type": "application/json"
			},
			body: JSON.stringify(value)
		});
		if (response.status === 412) return null;
		if (!response.ok) throw new Error(`Không thể tạo khóa hoặc mốc quét GCS (HTTP ${response.status}).`);
		const result = await response.json();
		if (!result.generation) throw new Error("GCS không trả về generation; khóa được giữ lại để kiểm tra.");
		return result.generation;
	}
	async acquire() {
		return this.create("social-listening/scan-lock.json", {
			id: randomUUID(),
			revision: process.env.K_REVISION ?? "local",
			instance: hostname(),
			pid: process.pid,
			startedAt: (/* @__PURE__ */ new Date()).toISOString()
		});
	}
	async claimSlot(slot) {
		return await this.create(`social-listening/scan-slots/${slot}.json`, {
			slot,
			claimedAt: (/* @__PURE__ */ new Date()).toISOString()
		}) !== null;
	}
	async release(generation) {
		const response = await this.request(`o/${encodeURIComponent("social-listening/scan-lock.json")}?ifGenerationMatch=${encodeURIComponent(generation)}`, { method: "DELETE" });
		if (!response.ok) throw new Error(`Không thể giải phóng khóa quét generation ${generation} (HTTP ${response.status}).`);
	}
};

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
		description: "Tổng hợp Báo cáo báo chí lãnh đạo (điểm báo hôm nay, theo ngày, theo tuần) về Sun Group (Tập đoàn Sun Group, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027) từ kho dữ liệu Lắng nghe dư luận, gom theo ngày đăng gốc (published_date, +07:00) trên tập bài đúng chủ đề và không phải tin cũ đào lại (is_relevant = 1 AND is_old_recycled = 0). Hiển thị minh bạch nguồn chỉ số lượt đọc/tương tác và phân bổ hạng đầu báo Tier 1/2/3. Dùng cho yêu cầu điểm báo có bảng số liệu; với câu hỏi nhanh ad-hoc, dùng listening_quick_brief.",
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
				description: "Lọc theo bộ từ khóa của 1 watchlist cụ thể (vd: \"sun-group\", \"phu-quoc\", \"apec-phu-quoc\")."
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
					text: formatIsoDatesInText(lines.join("\n"))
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
				const wl = (runtime.workflow ? await runtime.workflow.getWatchlist(watchlistId) : void 0) ?? runtime.watchlists.getWatchlist(watchlistId);
				if (!wl) throw new Error(`Không tìm thấy watchlist '${watchlistId}'.`);
				keywords = wl.keywords;
			}
			const reportOptions = {
				dateFrom,
				dateTo,
				keywords,
				includeUnanalyzed: args.includeUnanalyzed
			};
			const report = runtime.storage ? await runtime.storage.getEffectiveDailyPressReport(reportOptions) : runtime.repo.dailyPressReport(reportOptions);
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
				description: "Danh sách ID bài viết trong kho dữ liệu Lắng nghe dư luận cần làm giàu nội dung (tối đa 10 bài/lượt)."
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
			const mentionRepo = runtime.mentionsAsync ?? runtime.repo;
			const records = await mentionRepo.getByIds(ids);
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
					await mentionRepo.updateMediaText(id, text);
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
					await mentionRepo.updateMediaText(id, cleanedText, cleanedText);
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
//#region src/pipeline/fetch-pipeline.ts
const ALL_MENTION_SOURCES = [
	"rss_news",
	"apify",
	"smcc",
	"socialheat"
];
function isMentionSource(value) {
	return ALL_MENTION_SOURCES.includes(value);
}
function dedupeStrings$2(items) {
	const seen = /* @__PURE__ */ new Set();
	const out = [];
	for (const raw of items) {
		const trimmed = raw.trim();
		if (!trimmed || seen.has(trimmed)) continue;
		seen.add(trimmed);
		out.push(trimmed);
	}
	return out;
}
async function listEffectiveWatchlists(runtime) {
	if (runtime.workflow) {
		const fromWorkflow = await runtime.workflow.listWatchlists();
		if (fromWorkflow.length > 0) return fromWorkflow;
	}
	return runtime.watchlists.listWatchlists();
}
/**
* Resolve keywords, excludeKeywords, and target sources from optional `query`,
* `keywords`, `watchlistId`, and `sources` parameters.
* Throws loudly when an explicit `watchlistId` does not exist.
*/
async function resolveFetchScope(runtime, input) {
	const explicitKeywords = dedupeStrings$2([...input.query ? [input.query] : [], ...input.keywords ?? []]);
	const hasExplicitQueryOrKeywords = explicitKeywords.length > 0;
	const allWatchlists = await listEffectiveWatchlists(runtime);
	let keywords = [...explicitKeywords];
	let excludeKeywords = [];
	let targetSources = [];
	let resolvedWatchlistId = null;
	if (input.watchlistId !== void 0 && input.watchlistId.trim().length > 0) {
		const watchlistId = input.watchlistId.trim();
		const wl = allWatchlists.find((w) => w.id === watchlistId);
		if (!wl) throw new Error(`Không tìm thấy watchlist '${watchlistId}'.`);
		resolvedWatchlistId = wl.id;
		if (keywords.length === 0) keywords = [...wl.keywords];
		excludeKeywords = [...wl.excludeKeywords];
		targetSources = [...wl.sources];
	} else if (keywords.length === 0) {
		const enabled = allWatchlists.filter((w) => w.enabled);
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
	if (input.sources && input.sources.length > 0) targetSources = [...new Set(input.sources.filter(isMentionSource))];
	if (targetSources.length === 0) targetSources = [...runtime.enabledSources && runtime.enabledSources.length > 0 ? runtime.enabledSources : runtime.config.enabledSources];
	return {
		keywords,
		excludeKeywords,
		targetSources,
		watchlistId: resolvedWatchlistId,
		hasExplicitQueryOrKeywords
	};
}
/**
* Shared live-fetch, URL deduplication, 48h Union-Find event clustering, and persistence
* pipeline reused across `listening_fetch_mentions` and `listening_quick_brief`.
* Per-source adapter failures are caught as non-fatal warnings so partial results still succeed.
*/
async function runMentionFetchPipeline(runtime, options) {
	options.signal.throwIfAborted();
	const sinceHours = Math.max(1, Math.min(720, Math.trunc(options.sinceHours ?? 48)));
	const limit = Math.max(1, Math.min(200, Math.trunc(options.limit ?? 50)));
	const scope = await resolveFetchScope(runtime, options);
	options.signal.throwIfAborted();
	if (scope.keywords.length === 0) return {
		fetched: 0,
		inserted: 0,
		updated: 0,
		deduplicated: 0,
		pendingIds: [],
		normalizedIds: [],
		sourcesRun: [],
		warnings: ["Không có từ khóa hoặc watchlist nào đang bật; bỏ qua thu thập để tránh kéo tin rác."],
		scope,
		now: /* @__PURE__ */ new Date()
	};
	const warnings = [];
	const sourcesRun = [];
	const rawItems = [];
	for (const source of scope.targetSources) {
		options.signal.throwIfAborted();
		const adapter = runtime.adapters[source];
		if (!adapter) continue;
		sourcesRun.push(source);
		try {
			const result = await adapter.fetch({
				keywords: scope.keywords,
				excludeKeywords: scope.excludeKeywords,
				sinceHours,
				limit,
				signal: options.signal
			});
			if (result.warning) warnings.push(result.warning);
			rawItems.push(...result.items);
		} catch (error) {
			if (options.signal.aborted) throw error;
			warnings.push(`Nguồn ${source} gặp lỗi: ${error instanceof Error ? error.message : String(error)}`);
		}
	}
	options.signal.throwIfAborted();
	const now = /* @__PURE__ */ new Date();
	const normalized = rawItems.map((raw) => normalizeMention(raw, now));
	const windowStartIso = computeClusterWindowStartIso(normalized, now);
	const mentionRepo = runtime.mentionsAsync ?? runtime.repo;
	assignEventClusters(normalized, await mentionRepo.findRecentForClustering(windowStartIso, 300));
	options.signal.throwIfAborted();
	const summary = await mentionRepo.upsertMany(normalized);
	return {
		fetched: normalized.length,
		inserted: summary.inserted,
		updated: summary.updated,
		deduplicated: summary.deduplicated,
		pendingIds: summary.pendingIds,
		normalizedIds: normalized.map((m) => m.id),
		sourcesRun,
		warnings,
		scope,
		now
	};
}

//#endregion
//#region src/tools/fetch-mentions.ts
function createFetchMentionsTool(runtime) {
	return defineTool({
		name: "listening_fetch_mentions",
		description: "Thu thập tin bài mới về Sun Group (Tập đoàn Sun Group, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027) từ báo chí VN (RSS/Google News) và các nguồn MXH đã bật (Apify/SMCC/SocialHeat), chuẩn hóa ngày đăng gốc (+07:00), khử trùng URL, gom cụm sự kiện 48h và lưu vào kho dữ liệu Lắng nghe dư luận. Dùng khi cần quy trình thu thập + lọc ngữ nghĩa nhiều bước; với câu hỏi nhanh \"hôm nay có thông tin/tin tức gì mới về Sun Group\", ưu tiên gọi listening_quick_brief.",
		environment: "independent",
		timeoutMs: 6e4,
		parameters: {
			watchlistId: {
				type: "string",
				description: "Mã watchlist cần kéo tin (vd: \"sun-group\", \"phu-quoc\", \"apec-phu-quoc\"). Nếu bỏ trống và không truyền keywords, kéo toàn bộ watchlist đang bật."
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
					text: formatIsoDatesInText(lines.join("\n"))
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
			const result = await runMentionFetchPipeline(runtime, {
				watchlistId: args.watchlistId,
				keywords: args.keywords,
				sources: args.sources,
				sinceHours: args.sinceHours,
				limit: args.limit,
				signal: exec.signal
			});
			exec.signal.throwIfAborted();
			const pendingRecords = await (runtime.mentionsAsync ?? runtime.repo).getByIds(result.pendingIds.slice(0, 30));
			return {
				inserted: result.inserted,
				updated: result.updated,
				deduplicated: result.deduplicated,
				sourcesRun: result.sourcesRun,
				warnings: result.warnings,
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
//#region src/tools/generate-action.ts
function dedupeStrings$1(items) {
	const seen = /* @__PURE__ */ new Set();
	const out = [];
	for (const raw of items) {
		const trimmed = raw.trim();
		if (!trimmed || seen.has(trimmed)) continue;
		seen.add(trimmed);
		out.push(trimmed);
	}
	return out;
}
function formatCrisisPackMarkdown(title, data) {
	const lines = [
		`# Bộ tài liệu Ứng phó Khủng hoảng: ${title}`,
		"",
		"## 1. Tóm tắt bản chất sự vụ",
		data.incidentSummary,
		"",
		`**Cơ sở đánh giá mức độ nghiêm trọng:** ${data.severityJustification}`,
		"",
		"## 2. Thông cáo tạm thời (Holding Statement)",
		data.holdingStatement,
		"",
		"## 3. Bộ câu hỏi & trả lời (Q&A)"
	];
	data.qna.forEach((item, idx) => {
		lines.push(`${idx + 1}. **${item.question}**`);
		lines.push(`   ${item.answer}`);
	});
	lines.push("", "## 4. Checklist hành động 0–24 giờ theo phòng ban");
	for (const item of data.checklist) lines.push(`- [${item.done ? "x" : " "}] (${item.window}) **${item.department}**: ${item.action}`);
	lines.push("", "## 5. Lưu ý cho Người phát ngôn");
	lines.push("**Nên nói:**");
	for (const s of data.spokespersonNotes.say) lines.push(`- ${s}`);
	lines.push("**Tránh nói:**");
	for (const a of data.spokespersonNotes.avoid) lines.push(`- ${a}`);
	return lines.join("\n");
}
function formatSocialCareMarkdown(channel, data) {
	const lines = [
		`# Phương án Phản hồi Social Care (Kênh: ${channel})`,
		"",
		"## Phân loại nguồn tin",
		`- **Nhãn:** ${data.sourceAssessment.tag} (độ tin cậy ${Math.round(data.sourceAssessment.confidence * 100)}%)`,
		`- **Lý do:** ${data.sourceAssessment.rationale}`,
		`- **Khuyến nghị xử lý:** ${data.sourceAssessment.recommendedHandling}`,
		"",
		"## 3 phương án phản hồi đề xuất"
	];
	data.replies.forEach((reply, idx) => {
		lines.push(`### Phương án ${idx + 1}: ${reply.label} (\`${reply.style}\`)`);
		lines.push(reply.text, "");
	});
	return lines.join("\n").trim();
}
function formatOpportunityBriefMarkdown(title, data) {
	const lines = [
		`# Gói Cơ hội Truyền thông & Brief Video: ${title}`,
		"",
		"## 1. Nháp bài đăng Facebook nối sóng",
		data.facebookPostDraft,
		"",
		"## 2. Góc khai thác bài PR mở rộng"
	];
	data.prAngles.forEach((angle, idx) => {
		lines.push(`${idx + 1}. **${angle.headline}** (${angle.targetOutletTier})`);
		lines.push(`   ${angle.angle}`);
	});
	lines.push("", "## 3. Brief Kịch bản Video ngắn", `- **Tiêu đề:** ${data.videoBrief.title}`, `- **Thời lượng dự kiến:** ${data.videoBrief.durationSec} giây`, `- **Hook 3 giây đầu:** ${data.videoBrief.hook3s}`, `- **Thông điệp chính:** ${data.videoBrief.keyMessage}`, `- **CTA:** ${data.videoBrief.cta}`, "", "**Dàn ý cảnh quay:**");
	for (const scene of data.videoBrief.scenes) lines.push(`- **${scene.beat}** | Hình ảnh: ${scene.visual} | Lời bình: ${scene.voiceover}`);
	return lines.join("\n");
}
function createGenerateActionTool(runtime) {
	return defineTool({
		name: "listening_generate_action",
		description: "Gọi AI Action Engine theo 3 nhánh nghiệp vụ: crisis_pack (Nhánh A - Holding Statement, 5 Q&A, Checklist 0-24h), social_care_reply (Nhánh B - phân loại nguồn & 3 câu trả lời theo kênh), hoặc opportunity_brief (Nhánh C - bài Facebook, 2 góc PR, Brief Video ngắn). Hỗ trợ lưu thẳng bản nháp vào Hồ sơ sự vụ.",
		environment: "independent",
		timeoutMs: 6e4,
		parameters: {
			kind: {
				type: "string",
				enum: [
					"crisis_pack",
					"social_care_reply",
					"opportunity_brief"
				],
				required: true,
				description: "Nhánh hành động cần sinh: crisis_pack (Nhánh A), social_care_reply (Nhánh B), opportunity_brief (Nhánh C)."
			},
			title: {
				type: "string",
				description: "Tiêu đề sự vụ hoặc chủ đề cơ hội truyền thông."
			},
			clusterId: {
				type: "string",
				description: "Mã cụm sự kiện để nạp các bài nguồn liên quan."
			},
			mentionIds: {
				type: "array",
				items: { type: "string" },
				description: "Danh sách ID bài viết nguồn dùng làm ngữ cảnh."
			},
			channel: {
				type: "string",
				enum: [
					"facebook",
					"tiktok",
					"youtube",
					"press"
				],
				description: "Kênh phản hồi mục tiêu (dùng cho social_care_reply, mặc định facebook)."
			},
			customContext: {
				type: "string",
				description: "Ngữ cảnh bổ sung, định hướng giọng thương hiệu hoặc trọng tâm khai thác."
			},
			saveToCaseId: {
				type: "string",
				description: "Nếu cung cấp, lưu ngay bản nháp CaseDraft vào Hồ sơ sự vụ có mã tương ứng."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					kind: {
						type: "string",
						enum: [
							"crisis_pack",
							"social_care_reply",
							"opportunity_brief"
						],
						required: true
					},
					draftId: {
						type: "string",
						required: true
					},
					model: {
						oneOf: [{ type: "string" }, { type: "null" }],
						required: true
					},
					savedToCaseId: {
						oneOf: [{ type: "string" }, { type: "null" }],
						required: true
					},
					renderedMarkdown: {
						type: "string",
						required: true
					},
					data: {
						type: "json",
						required: true
					}
				}
			},
			render(_args, value) {
				const footer = value.savedToCaseId ? `\n\n---\nĐã lưu bản nháp \`${value.draftId}\` vào Hồ sơ sự vụ \`${value.savedToCaseId}\`.` : "";
				return [{
					type: "text",
					text: formatIsoDatesInText(`${value.renderedMarkdown}${footer}`)
				}];
			},
			presentationMeta(_args, value) {
				return {
					kind: "generate_action",
					actionKind: value.kind,
					draftId: value.draftId,
					savedToCaseId: value.savedToCaseId,
					model: value.model
				};
			}
		},
		async execute(args, exec) {
			exec.signal.throwIfAborted();
			const engine = runtime.actionEngine;
			if (!engine) throw new Error("Động cơ AI Action Engine chưa được khởi tạo. Vui lòng kiểm tra cấu hình plugin.");
			const saveToCaseId = args.saveToCaseId?.trim() || void 0;
			let targetCase = void 0;
			if (saveToCaseId) {
				if (!runtime.workflow) throw new Error("Không thể lưu bản nháp vì kho Hồ sơ sự vụ (workflow) chưa được khởi tạo.");
				targetCase = await runtime.workflow.getCase(saveToCaseId);
				if (!targetCase) throw new Error(`Không tìm thấy Hồ sơ sự vụ để lưu bản nháp: ${saveToCaseId}`);
			}
			const mentionMap = /* @__PURE__ */ new Map();
			const explicitIds = dedupeStrings$1([...args.mentionIds ?? [], ...targetCase && (!args.mentionIds || args.mentionIds.length === 0) ? targetCase.mentionIds : []]);
			if (explicitIds.length > 0) for (const m of runtime.repo.getByIds(explicitIds)) mentionMap.set(m.id, m);
			const clusterId = args.clusterId?.trim() || targetCase?.clusterId;
			if (clusterId && mentionMap.size === 0) {
				const queried = runtime.repo.query({ limit: 500 });
				for (const m of queried.items) if (m.eventClusterId === clusterId) mentionMap.set(m.id, m);
			}
			const mentions = [...mentionMap.values()];
			const resolvedTitle = args.title?.trim() || targetCase?.title || mentions[0]?.title || "Sự vụ truyền thông Sun Group";
			const nowIso = toVietnamIso(/* @__PURE__ */ new Date()).iso;
			const draftId = `draft-${randomUUID().slice(0, 8)}`;
			const modelLabel = engine.getCurrentModelLabel() ?? null;
			let draft;
			let renderedMarkdown;
			if (args.kind === "crisis_pack") {
				const pack = await engine.generateCrisisPack({
					incidentTitle: resolvedTitle,
					mentions,
					caseContext: args.customContext,
					signal: exec.signal
				});
				draft = {
					id: draftId,
					kind: "crisis_pack",
					createdAt: nowIso,
					...modelLabel ? { model: modelLabel } : {},
					data: pack
				};
				renderedMarkdown = formatCrisisPackMarkdown(resolvedTitle, pack);
			} else if (args.kind === "social_care_reply") {
				const primaryMention = mentions[0];
				if (!primaryMention) throw new Error("Cần cung cấp ít nhất 1 bài viết nguồn (mentionIds, clusterId hoặc saveToCaseId có bài gắn kèm) để soạn phản hồi Social Care.");
				const channel = args.channel ?? "facebook";
				const replyData = await engine.generateSocialCareReply({
					mention: primaryMention,
					channel,
					brandTone: args.customContext,
					signal: exec.signal
				});
				draft = {
					id: draftId,
					kind: "social_care_reply",
					channel,
					createdAt: nowIso,
					...modelLabel ? { model: modelLabel } : {},
					data: replyData
				};
				renderedMarkdown = formatSocialCareMarkdown(channel, replyData);
			} else {
				const brief = await engine.generateOpportunityBrief({
					title: resolvedTitle,
					mentions,
					focusTopic: args.customContext,
					signal: exec.signal
				});
				draft = {
					id: draftId,
					kind: "opportunity_brief",
					createdAt: nowIso,
					...modelLabel ? { model: modelLabel } : {},
					data: brief
				};
				renderedMarkdown = formatOpportunityBriefMarkdown(resolvedTitle, brief);
			}
			exec.signal.throwIfAborted();
			if (targetCase && runtime.workflow) await runtime.workflow.upsertCase({
				...targetCase,
				drafts: [...targetCase.drafts, draft],
				updatedAt: nowIso
			});
			return {
				kind: args.kind,
				draftId,
				model: modelLabel,
				savedToCaseId: targetCase ? targetCase.id : null,
				renderedMarkdown,
				data: JSON.parse(JSON.stringify(draft.data))
			};
		}
	});
}

//#endregion
//#region src/tools/manage-case.ts
const STATUS_LABELS = {
	new: "Mới tiếp nhận",
	verifying: "Đang xác minh",
	pending_approval: "Chờ phê duyệt",
	mitigating: "Đang xử lý",
	resolved: "Đã đóng"
};
function dedupeStrings(items) {
	const seen = /* @__PURE__ */ new Set();
	const out = [];
	for (const raw of items) {
		const trimmed = raw.trim();
		if (!trimmed || seen.has(trimmed)) continue;
		seen.add(trimmed);
		out.push(trimmed);
	}
	return out;
}
function resolveMentionsForCase(runtime, clusterId, mentionIds) {
	const byId = /* @__PURE__ */ new Map();
	const ids = mentionIds ? dedupeStrings(mentionIds) : [];
	if (ids.length > 0) for (const m of runtime.repo.getByIds(ids)) byId.set(m.id, m);
	if (clusterId) {
		const queried = runtime.repo.query({ limit: 500 });
		for (const m of queried.items) if (m.eventClusterId === clusterId) byId.set(m.id, m);
	}
	return [...byId.values()];
}
function highestCrisisLevel(mentions) {
	let max = 0;
	for (const m of mentions) if (m.crisisLevel > max) max = m.crisisLevel;
	return max;
}
function summarizeCase(record) {
	const checklistDone = record.checklist.filter((item) => item.done).length;
	return {
		id: record.id,
		title: record.title,
		clusterId: record.clusterId ?? null,
		status: record.status,
		severity: record.severity,
		assignee: record.assignee ?? null,
		summary: record.summary,
		notes: record.notes ?? null,
		mentionCount: record.mentionIds.length,
		checklistTotal: record.checklist.length,
		checklistDone,
		draftCount: record.drafts.length,
		createdAt: record.createdAt,
		updatedAt: record.updatedAt
	};
}
function createManageCaseTool(runtime) {
	return defineTool({
		name: "listening_manage_case",
		description: "Quản trị Hồ sơ sự vụ truyền thông theo cụm bài viết: liệt kê, tạo mới từ clusterId/mentionIds (kế thừa mức nghiêm trọng cao nhất), cập nhật vòng đời (new/verifying/mitigating/resolved), người phụ trách, ghi chú, đánh dấu checklist hoặc xóa hồ sơ.",
		environment: "independent",
		parameters: {
			action: {
				type: "string",
				enum: [
					"list",
					"create",
					"update",
					"toggle_checklist",
					"delete"
				],
				required: true,
				description: "Thao tác cần thực hiện: list (xem danh sách), create (tạo mới), update (cập nhật trạng thái/thông tin), toggle_checklist (đánh dấu hạng mục checklist), delete (xóa hồ sơ)."
			},
			caseId: {
				type: "string",
				description: "Mã Hồ sơ sự vụ (bắt buộc với action = update, toggle_checklist, delete)."
			},
			title: {
				type: "string",
				description: "Tiêu đề Hồ sơ sự vụ (khi create hoặc update)."
			},
			clusterId: {
				type: "string",
				description: "Mã cụm sự kiện để gom các bài viết liên quan khi tạo Hồ sơ sự vụ."
			},
			mentionIds: {
				type: "array",
				items: { type: "string" },
				description: "Danh sách ID bài viết nguồn gắn với Hồ sơ sự vụ."
			},
			status: {
				type: "string",
				enum: [
					"new",
					"verifying",
					"mitigating",
					"resolved"
				],
				description: "Trạng thái vòng đời của Hồ sơ sự vụ (dùng để lọc khi list hoặc cập nhật khi update)."
			},
			minSeverity: {
				type: "integer",
				enum: [
					0,
					1,
					2,
					3
				],
				description: "Lọc mức độ nghiêm trọng tối thiểu khi action = list."
			},
			severity: {
				type: "integer",
				enum: [
					0,
					1,
					2,
					3
				],
				description: "Mức độ nghiêm trọng (0–3). Khi create, hệ thống tự kế thừa mức cao nhất từ cụm bài nếu không truyền hoặc thấp hơn."
			},
			assignee: {
				type: "string",
				description: "Người hoặc bộ phận phụ trách xử lý sự vụ."
			},
			summary: {
				type: "string",
				description: "Tóm tắt diễn biến sự vụ."
			},
			notes: {
				type: "string",
				description: "Ghi chú tiến độ xử lý nội bộ."
			},
			checklist: {
				type: "array",
				description: "Danh sách hạng mục checklist công việc theo phòng ban (khi create hoặc update).",
				items: {
					type: "object",
					additionalProperties: false,
					properties: {
						id: { type: "string" },
						window: {
							type: "string",
							required: true
						},
						department: {
							type: "string",
							required: true
						},
						action: {
							type: "string",
							required: true
						},
						done: { type: "boolean" }
					}
				}
			},
			checklistItemId: {
				type: "string",
				description: "Mã hạng mục checklist cần đánh dấu khi action = toggle_checklist."
			},
			done: {
				type: "boolean",
				description: "Trạng thái hoàn thành mới khi action = toggle_checklist (mặc định đảo trạng thái hiện tại)."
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
					caseId: {
						oneOf: [{ type: "string" }, { type: "null" }],
						required: true
					},
					deleted: {
						type: "boolean",
						required: true
					},
					cases: {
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
								clusterId: {
									oneOf: [{ type: "string" }, { type: "null" }],
									required: true
								},
								status: {
									type: "string",
									enum: [
										"new",
										"verifying",
										"pending_approval",
										"mitigating",
										"resolved"
									],
									required: true
								},
								severity: {
									type: "integer",
									enum: [
										0,
										1,
										2,
										3
									],
									required: true
								},
								assignee: {
									oneOf: [{ type: "string" }, { type: "null" }],
									required: true
								},
								summary: {
									type: "string",
									required: true
								},
								notes: {
									oneOf: [{ type: "string" }, { type: "null" }],
									required: true
								},
								mentionCount: {
									type: "integer",
									required: true
								},
								checklistTotal: {
									type: "integer",
									required: true
								},
								checklistDone: {
									type: "integer",
									required: true
								},
								draftCount: {
									type: "integer",
									required: true
								},
								createdAt: {
									type: "string",
									required: true
								},
								updatedAt: {
									type: "string",
									required: true
								}
							}
						}
					}
				}
			},
			render(_args, value) {
				const lines = [value.action === "create" ? `Đã tạo Hồ sơ sự vụ ${value.caseId ?? ""}.` : value.action === "update" ? `Đã cập nhật Hồ sơ sự vụ ${value.caseId ?? ""}.` : value.action === "toggle_checklist" ? `Đã cập nhật trạng thái checklist cho Hồ sơ sự vụ ${value.caseId ?? ""}.` : value.action === "delete" ? value.deleted ? `Đã xóa Hồ sơ sự vụ ${value.caseId ?? ""}.` : `Không tìm thấy Hồ sơ sự vụ ${value.caseId ?? ""} để xóa.` : `Danh sách Hồ sơ sự vụ hiện có (${value.cases.length} hồ sơ):`];
				for (const item of value.cases) {
					const statusLabel = STATUS_LABELS[item.status] ?? item.status;
					const checklistText = item.checklistTotal > 0 ? `Checklist: ${item.checklistDone}/${item.checklistTotal}` : "Checklist: 0";
					lines.push(`- [${item.id}] Cấp ${item.severity} | ${statusLabel} | ${item.title} (${item.mentionCount} bài nguồn, ${checklistText}, ${item.draftCount} bản nháp${item.assignee ? `, Phụ trách: ${item.assignee}` : ""})`);
				}
				return [{
					type: "text",
					text: formatIsoDatesInText(lines.join("\n"))
				}];
			},
			presentationMeta(_args, value) {
				const openCount = value.cases.filter((c) => c.status !== "resolved").length;
				return {
					kind: "manage_case",
					action: value.action,
					caseId: value.caseId,
					count: value.cases.length,
					openCount
				};
			}
		},
		async execute(args, exec) {
			exec.signal.throwIfAborted();
			const workflow = runtime.workflow;
			if (!workflow) throw new Error("Kho trạng thái Hồ sơ sự vụ (workflow) chưa được khởi tạo. Vui lòng kiểm tra cấu hình lưu trữ của plugin.");
			const nowIso = toVietnamIso(/* @__PURE__ */ new Date()).iso;
			let targetCaseId = null;
			let deleted = false;
			if (args.action === "create") {
				const clusterId = args.clusterId?.trim() || void 0;
				const resolvedMentions = resolveMentionsForCase(runtime, clusterId, args.mentionIds ? dedupeStrings(args.mentionIds) : []);
				const combinedMentionIds = dedupeStrings(resolvedMentions.map((m) => m.id));
				const title = args.title?.trim() || resolvedMentions[0]?.title || (clusterId ? `Hồ sơ sự vụ ${clusterId}` : "");
				if (resolvedMentions.length === 0) throw new Error("Hồ sơ sự vụ phải được tạo từ bài đã lưu: truyền mentionIds hoặc clusterId có bài trong kho.");
				if (!title) throw new Error("Cần truyền tiêu đề (title) hoặc bài nguồn có tiêu đề khi tạo Hồ sơ sự vụ.");
				const inheritedSeverity = highestCrisisLevel(resolvedMentions);
				const requestedSeverity = args.severity ?? 1;
				const severity = Math.max(1, inheritedSeverity > requestedSeverity ? inheritedSeverity : requestedSeverity);
				const checklist = (args.checklist ?? []).map((item, idx) => ({
					id: item.id?.trim() || `chk-${idx + 1}-${randomUUID().slice(0, 6)}`,
					window: item.window.trim(),
					department: item.department.trim(),
					action: item.action.trim(),
					done: item.done ?? false
				}));
				const newCase = {
					id: `case-${randomUUID().slice(0, 8)}`,
					title,
					...clusterId ? { clusterId } : {},
					mentionIds: combinedMentionIds,
					status: "new",
					severity,
					...args.assignee?.trim() ? { assignee: args.assignee.trim() } : {},
					summary: args.summary?.trim() || resolvedMentions[0]?.summary || title,
					...args.notes?.trim() ? { notes: args.notes.trim() } : {},
					checklist,
					drafts: [],
					alertIds: [],
					flow: createFlow("Khung Chat", combinedMentionIds.length, nowIso),
					createdAt: nowIso,
					updatedAt: nowIso
				};
				exec.signal.throwIfAborted();
				await workflow.upsertCase(newCase);
				targetCaseId = newCase.id;
			} else if (args.action === "update") {
				const id = args.caseId?.trim();
				if (!id) throw new Error("Cần truyền caseId khi action = update.");
				exec.signal.throwIfAborted();
				const saved = await updateCaseAtomically(workflow, id, (existing) => {
					const updatedChecklist = args.checklist !== void 0 ? args.checklist.map((item, idx) => ({
						id: item.id?.trim() || `chk-${idx + 1}-${randomUUID().slice(0, 6)}`,
						window: item.window.trim(),
						department: item.department.trim(),
						action: item.action.trim(),
						done: item.done ?? false,
						updatedAt: nowIso
					})) : existing.checklist;
					const { assignee: _assignee, notes: _notes, ...base } = existing;
					const assignee = args.assignee !== void 0 ? args.assignee.trim() || void 0 : existing.assignee;
					const notes = args.notes !== void 0 ? args.notes.trim() || void 0 : existing.notes;
					return {
						...base,
						...assignee ? { assignee } : {},
						...notes ? { notes } : {},
						title: args.title?.trim() || existing.title,
						status: args.status ?? existing.status,
						severity: args.severity ?? existing.severity,
						summary: args.summary !== void 0 ? args.summary.trim() : existing.summary,
						mentionIds: args.mentionIds !== void 0 ? dedupeStrings(args.mentionIds) : existing.mentionIds,
						checklist: updatedChecklist,
						updatedAt: nowIso
					};
				});
				if (!saved) throw new Error(`Không tìm thấy Hồ sơ sự vụ: ${id}`);
				targetCaseId = saved.id;
			} else if (args.action === "toggle_checklist") {
				const id = args.caseId?.trim();
				const itemId = args.checklistItemId?.trim();
				if (!id) throw new Error("Cần truyền caseId khi action = toggle_checklist.");
				if (!itemId) throw new Error("Cần truyền checklistItemId khi action = toggle_checklist.");
				const existing = await workflow.getCase(id);
				if (!existing) throw new Error(`Không tìm thấy Hồ sơ sự vụ: ${id}`);
				let found = false;
				const nextChecklist = existing.checklist.map((item) => {
					if (item.id !== itemId) return item;
					found = true;
					return {
						...item,
						done: args.done !== void 0 ? args.done : !item.done,
						updatedAt: nowIso
					};
				});
				if (!found) throw new Error(`Không tìm thấy hạng mục checklist "${itemId}" trong Hồ sơ sự vụ ${id}.`);
				exec.signal.throwIfAborted();
				await workflow.upsertCase({
					...existing,
					checklist: nextChecklist,
					updatedAt: nowIso
				});
				targetCaseId = existing.id;
			} else if (args.action === "delete") {
				const id = args.caseId?.trim();
				if (!id) throw new Error("Cần truyền caseId khi action = delete.");
				exec.signal.throwIfAborted();
				deleted = await workflow.deleteCase(id);
				targetCaseId = id;
			}
			exec.signal.throwIfAborted();
			const listed = await workflow.listCases(args.action === "list" ? {
				...args.status ? { status: args.status } : {},
				...args.minSeverity !== void 0 ? { minSeverity: args.minSeverity } : {}
			} : void 0);
			return {
				action: args.action,
				caseId: targetCaseId,
				deleted,
				cases: listed.map(summarizeCase)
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
		description: "Xem, thêm mới, cập nhật hoặc xóa các bộ từ khóa theo dõi (watchlist như \"sun-group\", \"phu-quoc\", \"apec-phu-quoc\") và ngưỡng cảnh báo khủng hoảng trong kho dữ liệu Lắng nghe dư luận.",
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
		description: "Truy vấn và lọc linh hoạt các bài báo, bài đăng MXH về Sun Group (Tập đoàn Sun Group, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027) đã lưu trong kho dữ liệu Lắng nghe dư luận theo ngày đăng gốc (+07:00), kênh, sắc thái, mức khủng hoảng, chủ đề hoặc từ khóa. Dùng khi cần lọc sâu dữ liệu đã lưu; nếu người dùng hỏi \"hôm nay có thông tin/tin tức gì mới về Sun Group\", hãy ưu tiên gọi listening_quick_brief để quét tin mới nhất trước.",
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
				description: "Từ khóa tìm kiếm toàn văn trong kho dữ liệu Lắng nghe dư luận (vd: \"Sun Group\", \"Sun World\", \"Sun PhuQuoc Airways\", \"APEC 2027\")."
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
					text: formatIsoDatesInText(lines.join("\n"))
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
			const queryFilter = {
				dateFrom: args.dateFrom !== void 0 ? assertValidIsoDate(args.dateFrom, "dateFrom") : void 0,
				dateTo: args.dateTo !== void 0 ? assertValidIsoDate(args.dateTo, "dateTo") : void 0,
				channelType: args.channelType,
				sentiment: args.sentiment,
				minCrisisLevel: args.minCrisisLevel,
				onlyRelevant: args.onlyRelevant,
				excludeOldRecycled: args.excludeOldRecycled,
				topic: args.topic,
				search: args.search,
				limit: args.limit ?? 30
			};
			const result = runtime.storage ? await runtime.storage.getEffectiveMentions(queryFilter) : runtime.repo.query(queryFilter);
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
//#region src/tools/quick-brief.ts
const DEFAULT_QUICK_BRIEF_SINCE_HOURS = 48;
const DEFAULT_QUICK_BRIEF_LIMIT = 12;
const MAX_QUICK_BRIEF_LIMIT = 50;
const LIVE_FETCH_PER_SOURCE_LIMIT = 50;
function normalizeText(text) {
	return text.toLowerCase().normalize("NFC");
}
function foldVietnameseAccents(text) {
	return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "d").toLowerCase();
}
function isAsciiOnly(text) {
	return /^[\x00-\x7F]*$/.test(text);
}
function buildSnippet(m) {
	const raw = (m.summary?.trim() || m.content.trim() || m.mediaText.trim()).replace(/\s+/g, " ");
	if (raw.length <= 260) return raw;
	return `${raw.slice(0, 257)}...`;
}
function withinTimeWindow(m, cutoffMs) {
	if (!m.dateUncertain) {
		const publishedMs = Date.parse(m.publishedAt);
		if (Number.isFinite(publishedMs)) return publishedMs >= cutoffMs;
	}
	const collectedMs = Date.parse(m.collectedAt);
	if (Number.isFinite(collectedMs)) return collectedMs >= cutoffMs;
	return true;
}
function matchesScopeKeywords(m, keywords, excludeKeywords, freshlyFetchedIds) {
	const haystack = normalizeText(`${m.title}\n${m.content}\n${m.topic ?? ""}\n${m.summary ?? ""}`);
	if (m.isRelevant !== true && excludeKeywords.length > 0) for (const ex of excludeKeywords) {
		const needle = normalizeText(ex.trim());
		if (needle.length > 0 && haystack.includes(needle)) return false;
	}
	if (freshlyFetchedIds.has(m.id)) return true;
	if (keywords.length === 0) return true;
	if (keywords.some((kw) => matchesKeywordPhrase(haystack, kw))) return true;
	const asciiKeywords = keywords.filter((kw) => isAsciiOnly(kw));
	if (asciiKeywords.length > 0) {
		const foldedHaystack = foldVietnameseAccents(haystack);
		if (asciiKeywords.some((kw) => matchesKeywordPhrase(foldedHaystack, kw))) return true;
	}
	return false;
}
function createQuickBriefTool(runtime) {
	return defineTool({
		name: "listening_quick_brief",
		description: "Quét tin nóng trực tiếp và tổng hợp bản tin nhanh 1 bước cho Sun Group (Tập đoàn Sun Group, Sun World, Sun Property, Sun Hospitality, Sun PhuQuoc Airways, Phú Quốc, APEC 2027 và các thương hiệu/dự án trực thuộc). GỌI CÔNG CỤ NÀY ĐẦU TIÊN cho các câu hỏi như \"hôm nay có thông tin/tin tức gì mới về Sun Group\", \"điểm báo nhanh hôm nay\", \"tình hình dư luận / báo chí / mạng xã hội\". Tự động quét tin mới, khử trùng URL, gom cụm sự kiện, lưu vào kho dữ liệu Lắng nghe dư luận và trả về ngay thống kê sắc thái, cảnh báo khủng hoảng Cấp 2–3 cùng các cụm tin nổi bật kèm ngày đăng gốc (+07:00) và link.",
		environment: "independent",
		timeoutMs: 6e4,
		parameters: {
			query: {
				type: "string",
				description: "Cụm từ khóa tìm kiếm nhanh (vd: \"Sun Group\", \"Sun World\", \"Sun Property\", \"Sun Hospitality\", \"Sun PhuQuoc Airways\", \"Phú Quốc\", \"APEC 2027\")."
			},
			keywords: {
				type: "array",
				items: { type: "string" },
				description: "Danh sách từ khóa bổ sung/thay thế để quét và lọc (vd: [\"Sun Group\", \"Sun World\"]). Nếu bỏ trống cả query, keywords và watchlistId thì quét toàn bộ watchlist đang bật."
			},
			watchlistId: {
				type: "string",
				description: "Mã watchlist cần quét nhanh (vd: \"sun-group\", \"phu-quoc\", \"apec-phu-quoc\"). Dùng \"sun-group\" để phủ toàn bộ hệ sinh thái Sun Group."
			},
			sinceHours: {
				type: "integer",
				description: "Khung thời gian quét & tổng hợp tính từ hiện tại theo giờ (mặc định 48 giờ để phủ hôm nay và hôm qua; dùng 24 cho đúng 24h hôm nay, 72 cho 3 ngày gần nhất; tối đa 720)."
			},
			limit: {
				type: "integer",
				description: "Số cụm sự kiện / điểm tin nổi bật tối đa trả về (mặc định 12, tối đa 50)."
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
				description: "Danh sách nguồn dữ liệu cần quét. Mặc định theo cấu hình watchlist hoặc plugin."
			},
			refresh: {
				type: "boolean",
				description: "Có chạy quét tin trực tiếp trước khi tổng hợp hay không (mặc định true; đặt false để chỉ tóm tắt nhanh từ kho dữ liệu Lắng nghe dư luận)."
			}
		},
		output: {
			schema: {
				type: "object",
				additionalProperties: false,
				properties: {
					scope: {
						type: "object",
						additionalProperties: false,
						required: true,
						properties: {
							query: {
								oneOf: [{ type: "string" }, { type: "null" }],
								required: true
							},
							keywords: {
								type: "array",
								items: { type: "string" },
								required: true
							},
							watchlistId: {
								oneOf: [{ type: "string" }, { type: "null" }],
								required: true
							},
							sinceHours: {
								type: "integer",
								required: true
							},
							dateFrom: {
								type: "string",
								required: true
							},
							dateTo: {
								type: "string",
								required: true
							},
							refreshed: {
								type: "boolean",
								required: true
							}
						}
					},
					scan: {
						type: "object",
						additionalProperties: false,
						required: true,
						properties: {
							fetched: {
								type: "integer",
								required: true
							},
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
							}
						}
					},
					stats: {
						type: "object",
						additionalProperties: false,
						required: true,
						properties: {
							totalMatched: {
								type: "integer",
								required: true
							},
							clusterCount: {
								type: "integer",
								required: true
							},
							pressCount: {
								type: "integer",
								required: true
							},
							socialCount: {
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
							},
							highCrisisCount: {
								type: "integer",
								required: true
							},
							preliminaryHighRiskPending: {
								type: "integer",
								required: true
							}
						}
					},
					alerts: {
						type: "array",
						required: true,
						items: {
							type: "object",
							additionalProperties: false,
							properties: {
								mentionId: {
									type: "string",
									required: true
								},
								clusterId: {
									type: "string",
									required: true
								},
								crisisLevel: {
									type: "integer",
									required: true
								},
								sentiment: {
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
								publishedAt: {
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
								summary: {
									type: "string",
									required: true
								}
							}
						}
					},
					highlights: {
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
								mentionId: {
									type: "string",
									required: true
								},
								articleCount: {
									type: "integer",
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
								publishedAt: {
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
								snippet: {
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
								analysisStatus: {
									type: "string",
									required: true
								},
								topic: {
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
				const sc = value.scope;
				const s = value.stats;
				const lines = [`BẢN TIN NHANH LẮNG NGHE DƯ LUẬN — ${sc.query || (sc.watchlistId ? `watchlist:${sc.watchlistId}` : null) || (sc.keywords.length > 0 ? sc.keywords.slice(0, 3).join(", ") : "toàn bộ watchlist")} (${sc.sinceHours}h gần nhất: ${sc.dateFrom} → ${sc.dateTo})`];
				if (sc.refreshed) lines.push(`Quét trực tiếp [${value.scan.sourcesRun.join(", ") || "không có nguồn"}]: thu thập ${value.scan.fetched} bài, lưu mới ${value.scan.inserted}, cập nhật ${value.scan.updated}, bỏ trùng ${value.scan.deduplicated}. Khớp bộ lọc: ${s.totalMatched} bài (${s.clusterCount} cụm sự kiện | Báo chí: ${s.pressCount}, MXH: ${s.socialCount}).`);
				else lines.push(`Đọc nhanh từ kho dữ liệu Lắng nghe dư luận (refresh=false). Khớp bộ lọc: ${s.totalMatched} bài (${s.clusterCount} cụm sự kiện | Báo chí: ${s.pressCount}, MXH: ${s.socialCount}).`);
				if (value.scan.warnings.length > 0) lines.push(`Lưu ý nguồn: ${value.scan.warnings.join(" | ")}`);
				lines.push(`Sắc thái & rủi ro: +${s.positive} tích cực | ${s.neutral} trung lập | -${s.negative} tiêu cực | ${s.pending} chờ phân tích AI | Mức khủng hoảng cao nhất: Cấp ${s.maxCrisisLevel}.`);
				if (value.alerts.length > 0) {
					lines.push("", `⚠️ CẢNH BÁO KHỦNG HOẢNG CẤP 2–3 (${value.alerts.length} tin):`);
					for (const alert of value.alerts) lines.push(`- [${alert.mentionId}] [Cấp ${alert.crisisLevel} | ${alert.sentiment}] (${alert.publishedAt} +07:00 | ${alert.publisher} Tier ${alert.publisherTier}) ${alert.title}\n  ${alert.summary}\n  Link: ${alert.url}`);
				} else if (s.preliminaryHighRiskPending > 0) lines.push(`⚠️ Chưa có cảnh báo Cấp 2–3 đã xác nhận; phát hiện ${s.preliminaryHighRiskPending} bài mới (pending) chứa từ khóa rủi ro cao — nên rà soát và lưu đánh giá bằng listening_save_analysis.`);
				else lines.push("Cảnh báo khủng hoảng: Không phát hiện cảnh báo Cấp 2–3 nào trong khung thời gian này.");
				if (value.highlights.length > 0) {
					lines.push("", `Điểm tin & cụm sự kiện nổi bật (${value.highlights.length}/${s.clusterCount}):`);
					for (const item of value.highlights) {
						const uncertain = item.dateUncertain ? " [ngày đăng chưa chắc chắn]" : "";
						const countTag = item.articleCount > 1 ? `${item.articleCount} bài | ` : "";
						const topicTag = item.topic ? ` | Chủ đề: ${item.topic}` : "";
						lines.push(`- [${item.mentionId}] (${item.publishedAt} +07:00${uncertain} | ${item.publisher} Tier ${item.publisherTier} | ${countTag}${item.sentiment} | Cấp ${item.crisisLevel} | ${item.analysisStatus}${topicTag}) ${item.title}`);
						if (item.snippet) lines.push(`  Trích/Tóm tắt: ${item.snippet}`);
						lines.push(`  Link: ${item.url}`);
					}
				} else lines.push("", `Chưa ghi nhận bài viết mới phù hợp trong ${sc.sinceHours} giờ gần nhất.`);
				lines.push("", "Bước tiếp theo tùy chọn: gọi listening_daily_press_report để lập báo cáo lãnh đạo có bảng ngày, listening_save_analysis để chấm nhãn bài pending, listening_send_alert nếu có điểm nóng Cấp 2–3, hoặc listening_manage_case để mở hồ sơ sự vụ.");
				return [{
					type: "text",
					text: formatIsoDatesInText(lines.join("\n"))
				}];
			},
			presentationMeta(_args, value) {
				return {
					kind: "quick_brief",
					scope: value.scope,
					scan: {
						fetched: value.scan.fetched,
						inserted: value.scan.inserted,
						updated: value.scan.updated,
						deduplicated: value.scan.deduplicated,
						sourcesRun: value.scan.sourcesRun,
						warnings: value.scan.warnings
					},
					stats: value.stats,
					alerts: value.alerts.slice(0, 5),
					highlights: value.highlights.slice(0, 12)
				};
			}
		},
		async execute(args, exec) {
			exec.signal.throwIfAborted();
			const sinceHours = Math.max(1, Math.min(720, Math.trunc(args.sinceHours ?? DEFAULT_QUICK_BRIEF_SINCE_HOURS)));
			const limit = Math.max(1, Math.min(MAX_QUICK_BRIEF_LIMIT, Math.trunc(args.limit ?? DEFAULT_QUICK_BRIEF_LIMIT)));
			const refresh = args.refresh !== false;
			const normalizedQuery = args.query?.trim() || null;
			let scan = {
				fetched: 0,
				inserted: 0,
				updated: 0,
				deduplicated: 0,
				sourcesRun: [],
				warnings: []
			};
			let resolvedScope;
			let now;
			let freshlyFetchedIds = /* @__PURE__ */ new Set();
			if (refresh) {
				const fetchResult = await runMentionFetchPipeline(runtime, {
					watchlistId: args.watchlistId,
					query: normalizedQuery ?? void 0,
					keywords: args.keywords,
					sources: args.sources,
					sinceHours,
					limit: LIVE_FETCH_PER_SOURCE_LIMIT,
					signal: exec.signal
				});
				resolvedScope = fetchResult.scope;
				now = fetchResult.now;
				freshlyFetchedIds = new Set(fetchResult.normalizedIds);
				scan = {
					fetched: fetchResult.fetched,
					inserted: fetchResult.inserted,
					updated: fetchResult.updated,
					deduplicated: fetchResult.deduplicated,
					sourcesRun: fetchResult.sourcesRun,
					warnings: fetchResult.warnings
				};
			} else {
				resolvedScope = await resolveFetchScope(runtime, {
					watchlistId: args.watchlistId,
					query: normalizedQuery ?? void 0,
					keywords: args.keywords,
					sources: args.sources
				});
				now = /* @__PURE__ */ new Date();
			}
			exec.signal.throwIfAborted();
			const cutoffMs = now.getTime() - sinceHours * 3600 * 1e3;
			const dateFrom = toVietnamIso(new Date(cutoffMs)).date;
			const dateTo = toVietnamIso(now).date;
			const queryFilter = {
				dateFrom,
				dateTo,
				excludeOldRecycled: true,
				limit: 500
			};
			const matched = (runtime.storage ? await runtime.storage.getEffectiveMentions(queryFilter) : runtime.repo.query(queryFilter)).items.filter((m) => {
				if (m.isOldRecycled) return false;
				if (m.analysisStatus === "analyzed" && m.isRelevant === false) return false;
				if (!withinTimeWindow(m, cutoffMs)) return false;
				return matchesScopeKeywords(m, resolvedScope.keywords, resolvedScope.excludeKeywords, freshlyFetchedIds);
			});
			let pressCount = 0;
			let socialCount = 0;
			let positive = 0;
			let neutral = 0;
			let negative = 0;
			let pending = 0;
			let maxCrisisLevel = 0;
			let highCrisisCount = 0;
			const pendingTexts = [];
			for (const m of matched) {
				if (m.channelType === "press") pressCount += 1;
				else if (m.channelType === "social") socialCount += 1;
				if (m.sentiment === "positive") positive += 1;
				else if (m.sentiment === "neutral") neutral += 1;
				else if (m.sentiment === "negative") negative += 1;
				if (m.analysisStatus === "pending") {
					pending += 1;
					pendingTexts.push(`${m.title} ${m.content}`);
				}
				if (m.crisisLevel > maxCrisisLevel) maxCrisisLevel = m.crisisLevel;
				if (m.crisisLevel >= 2) highCrisisCount += 1;
			}
			const preliminaryHighRiskPending = countHighRiskHits(pendingTexts);
			const alerts = matched.filter((m) => m.crisisLevel >= 2).sort((a, b) => {
				if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel;
				if (a.publisherTier !== b.publisherTier) return a.publisherTier - b.publisherTier;
				return b.publishedAt.localeCompare(a.publishedAt);
			}).slice(0, 10).map((m) => ({
				mentionId: m.id,
				clusterId: m.eventClusterId ?? m.id,
				crisisLevel: m.crisisLevel,
				sentiment: m.sentiment ?? "pending",
				title: m.title,
				publisher: m.publisher,
				publisherTier: m.publisherTier,
				publishedAt: m.publishedAt,
				publishedDate: m.publishedDate,
				url: m.url,
				summary: buildSnippet(m)
			}));
			const consolidated = consolidateMentionClusters(matched);
			const clusterEntries = [...consolidated.entries()].map(([clusterId, items]) => {
				const rep = [...items].sort((a, b) => {
					if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel;
					if (a.publisherTier !== b.publisherTier) return a.publisherTier - b.publisherTier;
					return b.publishedAt.localeCompare(a.publishedAt);
				})[0];
				let clusterMaxCrisis = rep.crisisLevel;
				let engagementTotal = 0;
				let readCount = null;
				let latestPublishedAt = rep.publishedAt;
				let hasNegativeCrisis = false;
				for (const item of items) {
					if (item.crisisLevel > clusterMaxCrisis) clusterMaxCrisis = item.crisisLevel;
					engagementTotal += item.engagementTotal;
					if (item.readCount !== null) readCount = (readCount ?? 0) + item.readCount;
					if (item.publishedAt > latestPublishedAt) latestPublishedAt = item.publishedAt;
					if (item.crisisLevel >= 2 && item.sentiment === "negative") hasNegativeCrisis = true;
				}
				return {
					clusterId,
					mentionId: rep.id,
					articleCount: items.length,
					title: rep.title,
					publisher: rep.publisher,
					publisherTier: rep.publisherTier,
					channelType: rep.channelType,
					publishedAt: rep.publishedAt,
					publishedDate: rep.publishedDate,
					latestPublishedAt,
					dateUncertain: rep.dateUncertain,
					url: rep.url,
					snippet: buildSnippet(rep),
					sentiment: hasNegativeCrisis ? "negative" : rep.sentiment ?? "pending",
					crisisLevel: clusterMaxCrisis,
					analysisStatus: rep.analysisStatus,
					topic: rep.topic ?? "",
					engagementTotal,
					readCount
				};
			});
			clusterEntries.sort((a, b) => {
				const aAlert = a.crisisLevel >= 2 ? 1 : 0;
				const bAlert = b.crisisLevel >= 2 ? 1 : 0;
				if (bAlert !== aAlert) return bAlert - aAlert;
				if (b.crisisLevel !== a.crisisLevel) return b.crisisLevel - a.crisisLevel;
				const timeCmp = b.latestPublishedAt.localeCompare(a.latestPublishedAt);
				if (timeCmp !== 0) return timeCmp;
				if (b.articleCount !== a.articleCount) return b.articleCount - a.articleCount;
				return a.publisherTier - b.publisherTier;
			});
			const highlights = clusterEntries.slice(0, limit).map(({ latestPublishedAt: _latest, ...rest }) => rest);
			return {
				scope: {
					query: normalizedQuery,
					keywords: resolvedScope.keywords,
					watchlistId: resolvedScope.watchlistId,
					sinceHours,
					dateFrom,
					dateTo,
					refreshed: refresh
				},
				scan,
				stats: {
					totalMatched: matched.length,
					clusterCount: consolidated.size,
					pressCount,
					socialCount,
					positive,
					neutral,
					negative,
					pending,
					maxCrisisLevel,
					highCrisisCount,
					preliminaryHighRiskPending
				},
				alerts,
				highlights
			};
		}
	});
}

//#endregion
//#region src/tools/save-analysis.ts
function createSaveAnalysisTool(runtime) {
	return defineTool({
		name: "listening_save_analysis",
		description: "Lưu kết quả lọc ngữ nghĩa và chấm điểm khủng hoảng của AI (isRelevant, isOldRecycled, sentiment, crisisLevel, topic, summary) ngược vào kho dữ liệu Lắng nghe dư luận.",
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
			return await (runtime.mentionsAsync ?? runtime.repo).saveAnalysis(normalized);
		}
	});
}

//#endregion
//#region src/tools/index.ts
function createListeningTools(runtime) {
	return [
		createQuickBriefTool(runtime),
		createFetchMentionsTool(runtime),
		createEnrichArticleTool(runtime),
		createSaveAnalysisTool(runtime),
		createQueryMentionsTool(runtime),
		createDailyPressReportTool(runtime),
		createManageWatchlistTool(runtime),
		createSendAlertTool(runtime),
		createManageCaseTool(runtime),
		createGenerateActionTool(runtime)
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
	pollIntervalMinutes: Schema.number().min(1).max(1440).default(15).volatile(),
	enableBackgroundPoller: Schema.boolean().default(false).volatile(),
	crisisNegativeThreshold: Schema.number().min(0).max(1).default(.35),
	crisisSpikeMultiplier: Schema.number().min(1).max(20).default(2.5),
	enabledSources: Schema.array(Schema.union([
		Schema.const("rss_news"),
		Schema.const("apify"),
		Schema.const("smcc"),
		Schema.const("socialheat")
	])).default(["rss_news", "apify"]),
	apifyActorIds: Schema.array(Schema.string()).default([]),
	apifyManualEnabled: Schema.boolean().default(false),
	apifyMaxChargeUsd: Schema.number().min(.01).max(5).default(.25),
	apifyTimeoutSecs: Schema.number().min(1).max(120).default(30),
	apifyMaxItems: Schema.number().min(1).max(100).default(10),
	smccBaseUrl: Schema.string().default(""),
	socialheatBaseUrl: Schema.string().default(""),
	dataDir: Schema.string().default(""),
	storageMode: Schema.union([
		Schema.const("auto"),
		Schema.const("gcp"),
		Schema.const("local")
	]).default("auto"),
	gcpProjectId: Schema.string().default(""),
	gcpBigQueryDataset: Schema.string().default("marcom_social_listening"),
	gcpLocation: Schema.string().default("asia-southeast1"),
	brandKeywords: Schema.array(Schema.string()).default([
		"Sun Group",
		"Sungroup",
		"Sun World",
		"Sun Property",
		"Sun Hospitality",
		"Sun PhuQuoc Airways",
		"Sun Premier Village"
	]),
	brandLocations: Schema.array(Schema.string()).default(["Phú Quốc", "APEC"])
});
async function apply(ctx, config) {
	const sqliteRepo = new SqliteMentionRepository(config.dataDir && config.dataDir.trim().length > 0 ? join(config.dataDir.trim(), "mentions.db") : dshPath("data", "gaip-social-listening", "mentions.db"));
	const watchlists = await openWatchlistStore(ctx);
	const storage = await createHybridStorage({
		ctx,
		config,
		sqliteRepo,
		watchlists
	});
	if (storage.status.mode === "gcp") try {
		await ensureDefaultWatchlists(storage.workflow);
	} catch (error) {
		ctx.logger?.warn?.("gaip-social-listening: failed to seed default cloud watchlists:", error);
	}
	ctx.effect(() => async () => {
		await storage.close();
		await watchlists.close();
		sqliteRepo.close();
	}, "gaip-social-listening: storage lifecycle");
	const actionEngine = new ActionEngine({ ctx });
	const runtime = {
		ctx,
		config,
		repo: sqliteRepo,
		watchlists,
		workflow: storage.workflow,
		mentionsAsync: storage.mentions,
		storageStatus: storage.status,
		storage,
		actionEngine,
		enabledSources: [...config.enabledSources],
		scanCoordinator: process.env.PLUGIN_HUB_BUCKET ? new ScanCoordinator(process.env.PLUGIN_HUB_BUCKET) : void 0,
		adapters: {
			rss_news: new RssNewsAdapter(),
			apify: new ApifyAdapter(ctx, config),
			smcc: new SmccAdapter(ctx, config),
			socialheat: new SocialHeatAdapter(ctx, config)
		},
		fetchImpl: fetch
	};
	registerListeningTools(ctx, runtime);
	ctx.inject(["systemPrompt"], (subCtx) => {
		registerListeningRoutingPrompt(subCtx);
	});
	ctx.inject(["skills"], (subCtx) => {
		registerListeningSkills(subCtx);
	});
	ctx.inject(["connection"], (connCtx) => {
		registerSocialListeningRoutes(connCtx, runtime);
	});
	if (runtime.scanCoordinator) startHourlyScan(runtime);
	else startBackgroundPoller(runtime);
}

//#endregion
export { Config, apply, inject, name };