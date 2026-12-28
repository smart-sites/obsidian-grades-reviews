/*
 * Grades.com Reviews API client and Markdown formatting.
 *
 * Read-only: it lists businesses, reads reviews and review totals. It never
 * posts, replies or sends anything. The HTTP layer is passed in (a Transport),
 * so the same code runs in the app and in tests with mocked responses.
 */

export const BASE_URL = "https://app.grades.com/api/v1";
export const KEY_URL = "https://my.grades.com/connect";
export const KEY_MESSAGE = `Add your Grades.com API key in the plugin settings. Create one at ${KEY_URL}.`;

export interface HttpRequest {
	method: "GET";
	url: string;
	headers: Record<string, string>;
}

export interface HttpResponse {
	status: number;
	/** Parsed JSON body, or null when the body was not JSON. */
	json: unknown;
	headers: Record<string, string>;
}

export type Transport = (request: HttpRequest) => Promise<HttpResponse>;

/** A message that is safe to show to the user. Never contains the API key. */
export class GradesError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "GradesError";
	}
}

export interface Business {
	id: string;
	name: string;
	location: string;
	city: string;
}

export interface Review {
	id: string;
	site: string;
	siteName: string;
	rating: number | null;
	recommendation: string | null;
	author: string;
	/** Empty when the review has no text or its text may not be shown here. */
	text: string;
	/** Why the text is missing, when the review site does not allow showing it here. */
	note: string;
	publishedAt: string;
	url: string;
	reply: string;
}

export interface RatingSummary {
	averageRating: number | null;
	ratedTotal: number;
	reviewsTotal: number;
	computedAt: string;
}

export interface PlatformCount {
	name: string;
	count: number;
	averageRating: number | null;
}

export interface PeriodSummary {
	from: string;
	to: string;
	total: number;
	averageRating: number | null;
	responded: number;
	unanswered: number;
	platforms: PlatformCount[];
}

/*
 * Review sites whose terms do not allow their review text outside Grades.com.
 * Grades.com already withholds that text from API keys; this is a second
 * guard so such text never lands in a note even if the API sent it.
 */
const TEXT_WITHHELD_SITES = ["yelp"];
const WITHHELD_NOTE = "The review site does not allow showing this text here. Open the review to read it.";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(value: unknown): string {
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean") return String(value);
	return "";
}

function num(value: unknown): number | null {
	if (typeof value === "number" && Number.isFinite(value)) return value;
	if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
	return null;
}

function obj(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function rows(value: unknown): Record<string, unknown>[] {
	return Array.isArray(value) ? value.map(obj) : [];
}

export function isTextWithheld(row: Record<string, unknown>): boolean {
	const marks = [row.site, row.source, row.claimed_site].map((v) => str(v).toLowerCase());
	return marks.some((mark) => TEXT_WITHHELD_SITES.some((site) => mark === site || mark.startsWith(`${site}_`)));
}

export function checkBusinessId(value: string): string {
	const id = str(value).trim();
	if (!UUID_RE.test(id)) {
		throw new GradesError("Choose a business first (plugin settings, Choose business).");
	}
	return id.toLowerCase();
}

/** Local calendar date as YYYY-MM-DD. */
export function isoDate(date: Date): string {
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The last seven days, today included, as local dates. */
export function lastSevenDays(today: Date): { from: string; to: string } {
	const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 6);
	return { from: isoDate(start), to: isoDate(today) };
}

export class GradesClient {
	private readonly transport: Transport;
	private readonly apiKey: string;
	private readonly userAgent: string;

	constructor(transport: Transport, apiKey: string | null | undefined, userAgent: string) {
		this.transport = transport;
		this.apiKey = str(apiKey).trim();
		this.userAgent = userAgent;
	}

	toString(): string {
		return "GradesClient()";
	}

	private async get(path: string, params: Record<string, string | number | undefined> = {}): Promise<Record<string, unknown>> {
		const key = this.apiKey;
		if (!key || !/^[\x21-\x7e]+$/.test(key)) {
			throw new GradesError(KEY_MESSAGE);
		}
		const query = Object.entries(params)
			.filter(([, v]) => v !== undefined && v !== "")
			.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
			.join("&");
		let response: HttpResponse;
		try {
			response = await this.transport({
				method: "GET",
				url: `${BASE_URL}${path}${query ? `?${query}` : ""}`,
				headers: {
					Authorization: `Bearer ${key}`,
					Accept: "application/json",
					"User-Agent": this.userAgent,
				},
			});
		} catch {
			throw new GradesError("Could not reach Grades.com. Check your connection and try again.");
		}
		const data = obj(response.json);
		if (response.status >= 200 && response.status < 300) {
			if (response.json === null || typeof response.json !== "object" || Array.isArray(response.json)) {
				throw new GradesError("Grades.com sent an answer this plugin could not read. Please try again.");
			}
			return data;
		}
		if (response.status === 401) {
			throw new GradesError(`Grades.com did not accept the API key. Check it in the plugin settings or create a new one at ${KEY_URL}.`);
		}
		let detail = str(data.detail || data.title).slice(0, 300);
		if (response.status === 429) {
			detail = detail || "Too many requests.";
			const headers = Object.fromEntries(Object.entries(response.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
			const wait = str(headers["retry-after"]);
			if (/^\d+$/.test(wait)) detail += ` Try again in ${wait} seconds.`;
		}
		throw new GradesError(`${detail || "The request did not work."} (Grades.com, error ${response.status})`);
	}

	/** Businesses (locations) the API key can reach. */
	async listBusinesses(maxPages = 10): Promise<Business[]> {
		const businesses: Business[] = [];
		let cursor = "";
		for (let page = 0; page < maxPages; page++) {
			const result = await this.get("/companies", { limit: 100, cursor: cursor || undefined });
			for (const row of rows(result.data)) {
				const id = str(row.uuid);
				if (!UUID_RE.test(id)) continue;
				businesses.push({
					id,
					name: str(row.name) || "Unnamed business",
					location: str(row.location_nickname),
					city: str(obj(row.address).city),
				});
			}
			cursor = str(obj(result.meta).next_cursor);
			if (!cursor) break;
		}
		return businesses;
	}

	/** Reviews of one business, newest first. */
	async reviews(businessId: string, options: { limit?: number; publishedFrom?: string; publishedTo?: string } = {}): Promise<Review[]> {
		const id = checkBusinessId(businessId);
		const wanted = Math.min(Math.max(Math.trunc(options.limit ?? 10), 1), 100);
		const result = await this.get(`/companies/${id}/reviews`, {
			sort: "newest",
			limit: wanted,
			published_from: options.publishedFrom,
			published_to: options.publishedTo,
		});
		return rows(result.data).slice(0, wanted).map(toReview);
	}

	/** Overall average rating and review count. */
	async rating(businessId: string): Promise<RatingSummary> {
		const id = checkBusinessId(businessId);
		const data = obj((await this.get(`/companies/${id}/stats`)).data);
		const ratedTotal = num(data.total) ?? 0;
		return {
			averageRating: num(data.average_rating),
			ratedTotal,
			reviewsTotal: num(data.reviews_total) ?? ratedTotal,
			computedAt: str(data.computed_at),
		};
	}

	/** Totals for the calendar days from..to (YYYY-MM-DD, at most 366 days). */
	async period(businessId: string, from: string, to: string): Promise<PeriodSummary> {
		const id = checkBusinessId(businessId);
		const data = obj((await this.get(`/companies/${id}/stats/period`, { from, to })).data);
		return {
			from: str(data.from) || from,
			to: str(data.to) || to,
			total: num(data.total) ?? 0,
			averageRating: num(data.average_rating),
			responded: num(data.responded) ?? 0,
			unanswered: num(data.unanswered) ?? 0,
			platforms: rows(data.by_platform).map((row) => ({
				name: str(row.name) || str(row.platform) || "Other",
				count: num(row.count) ?? 0,
				averageRating: num(row.average_rating),
			})),
		};
	}
}

export function toReview(row: Record<string, unknown>): Review {
	const withheld = isTextWithheld(row);
	const text = withheld ? "" : str(row.text).trim();
	let note = str(row.text_notice).trim();
	if (withheld && !note) note = WITHHELD_NOTE;
	return {
		id: str(row.uuid),
		site: str(row.site),
		siteName: str(row.source_name) || str(row.site_name) || "a review site",
		rating: num(row.rating),
		recommendation: row.recommendation === "positive" || row.recommendation === "negative" ? row.recommendation : null,
		author: str(row.author).trim() || "A customer",
		text,
		note,
		publishedAt: str(row.published_at),
		url: /^https:\/\//i.test(str(row.external_url)) ? str(row.external_url) : "",
		reply: withheld ? "" : str(row.response_text).trim(),
	};
}

/* ---------- Markdown ---------- */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 20, 2026" from an ISO date or date-time; the input itself when it cannot be read. */
export function shortDate(value: string): string {
	const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || "");
	if (!m) return value || "";
	const month = MONTHS[Number(m[2]) - 1];
	return month ? `${month} ${Number(m[3])}, ${m[1]}` : value;
}

export function stars(rating: number | null): string {
	if (rating === null) return "";
	const full = Math.min(5, Math.max(0, Math.round(rating)));
	return "★".repeat(full) + "☆".repeat(5 - full);
}

export function formatAverage(value: number | null): string {
	return value === null ? "no rating yet" : `${value.toFixed(1)} out of 5`;
}

function plural(n: number, one: string, many: string): string {
	return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/**
 * Customer-written text, made inert for Markdown and the note app: no HTML,
 * no embeds, links, tags or block references, kept on one line per paragraph.
 */
export function cleanText(value: string): string {
	return value
		.replace(/\r\n?/g, "\n")
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/([[\]()`*_{}#|!~=^$%\\])/g, "\\$1")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function quote(text: string): string {
	return text
		.split("\n")
		.map((line) => (line ? `> ${line}` : ">"))
		.join("\n");
}

export function businessLabel(b: { name: string; location?: string; city?: string }): string {
	const extra = b.location || b.city;
	return extra && extra !== b.name ? `${b.name} (${extra})` : b.name;
}

export function reviewHeadline(review: Review): string {
	const score =
		review.rating !== null
			? stars(review.rating)
			: review.recommendation === "positive"
				? "Recommends"
				: review.recommendation === "negative"
					? "Does not recommend"
					: "No rating";
	const when = review.publishedAt ? `, ${shortDate(review.publishedAt)}` : "";
	return `${score} ${cleanText(review.author)} on ${cleanText(review.siteName)}${when}`;
}

function safeUrl(url: string): string {
	return url.replace(/[()<>\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);
}

export function reviewMarkdown(review: Review): string {
	const parts = [`### ${reviewHeadline(review)}`];
	if (review.text) parts.push(quote(cleanText(review.text)));
	else if (review.note) parts.push(`*${cleanText(review.note)}*`);
	if (review.reply) parts.push(`**Reply:** ${cleanText(review.reply).replace(/\n+/g, " ")}`);
	if (review.url) parts.push(`[Open the review](${safeUrl(review.url)})`);
	return parts.join("\n\n");
}

export function latestReviewsMarkdown(businessName: string, reviews: Review[], today: Date): string {
	const head = `## Latest reviews: ${cleanText(businessName)}\n\n*From Grades.com, ${shortDate(isoDate(today))}.*`;
	if (!reviews.length) return `${head}\n\nNo reviews yet.\n`;
	return `${head}\n\n${reviews.map(reviewMarkdown).join("\n\n")}\n`;
}

export function ratingLine(businessName: string, rating: RatingSummary): string {
	const avg = formatAverage(rating.averageRating);
	return `${cleanText(businessName)}: ${avg}, ${plural(rating.reviewsTotal, "review", "reviews")} on Grades.com`;
}

export function ratingMarkdown(businessName: string, rating: RatingSummary, today: Date): string {
	return `**${ratingLine(businessName, rating)}** (as of ${shortDate(isoDate(today))})\n`;
}

export function digestMarkdown(businessName: string, period: PeriodSummary, reviews: Review[]): string {
	const lines = [
		`## Weekly review digest: ${cleanText(businessName)}`,
		"",
		`*${shortDate(period.from)} to ${shortDate(period.to)}, from Grades.com.*`,
		"",
		`- New reviews: ${period.total.toLocaleString("en-US")}`,
		`- Average rating: ${formatAverage(period.averageRating)}`,
		`- Replied: ${period.responded.toLocaleString("en-US")}`,
		`- Still need a reply: ${period.unanswered.toLocaleString("en-US")}`,
	];
	const platforms = period.platforms.filter((p) => p.count > 0);
	if (platforms.length) {
		lines.push(
			`- By site: ${platforms
				.map((p) => `${cleanText(p.name)} ${p.count.toLocaleString("en-US")}${p.averageRating !== null ? ` (${p.averageRating.toFixed(1)})` : ""}`)
				.join(", ")}`,
		);
	}
	let out = lines.join("\n");
	if (reviews.length) {
		out += `\n\n${reviews.map(reviewMarkdown).join("\n\n")}`;
	} else if (period.total === 0) {
		out += "\n\nNo new reviews this week.";
	}
	return `${out}\n`;
}
