import { describe, expect, it } from "vitest";
import {
	BASE_URL,
	GradesClient,
	GradesError,
	KEY_MESSAGE,
	cleanText,
	digestMarkdown,
	isoDate,
	lastSevenDays,
	latestReviewsMarkdown,
	ratingLine,
	ratingMarkdown,
	reviewMarkdown,
	shortDate,
	stars,
	toReview,
	type HttpRequest,
	type HttpResponse,
} from "../src/core/grades";

const BIZ = "4b2551e3-0000-4000-8000-000000000001";
const KEY = "gk_test_abc123";

function mock(responses: Array<Partial<HttpResponse> | Error>) {
	const calls: HttpRequest[] = [];
	const transport = async (req: HttpRequest): Promise<HttpResponse> => {
		calls.push(req);
		const next = responses.shift();
		if (!next) throw new Error("no mocked response left");
		if (next instanceof Error) throw next;
		return { status: 200, json: {}, headers: {}, ...next };
	};
	return { calls, client: new GradesClient(transport, KEY, "test-agent/1.0") };
}

const googleRow = {
	uuid: "924b265a-d5eb-4c8a-a88b-753a5aaba92a",
	source: "google_maps",
	source_name: "Google",
	site: "google",
	rating: 5,
	recommendation: null,
	text: "Great team.\nOn time.",
	author: "Jane D.",
	published_at: "2026-12-20T15:04:05Z",
	external_url: "https://maps.google.com/review/1",
	response_text: "Thank you, Jane!",
};

const withheldRow = {
	uuid: "924b265a-d5eb-4c8a-a88b-753a5aaba92b",
	source: "yelp_apify",
	source_name: "Review site",
	site: "yelp",
	rating: 2,
	text: "This text must never reach a note.",
	author: "Sam",
	published_at: "2026-12-19",
	external_url: "https://example.com/r/2",
	response_text: "A reply that must not be copied either.",
};

describe("requests", () => {
	it("sends the key as a bearer token with JSON accept and user agent", async () => {
		const { calls, client } = mock([{ json: { data: [], meta: {} } }]);
		await client.listBusinesses();
		expect(calls).toHaveLength(1);
		expect(calls[0]!.method).toBe("GET");
		expect(calls[0]!.url).toBe(`${BASE_URL}/companies?limit=100`);
		expect(calls[0]!.headers).toEqual({
			Authorization: `Bearer ${KEY}`,
			Accept: "application/json",
			"User-Agent": "test-agent/1.0",
		});
	});

	it("refuses to call without a key", async () => {
		const calls: HttpRequest[] = [];
		const client = new GradesClient(async (r) => (calls.push(r), { status: 200, json: {}, headers: {} }), "", "x");
		await expect(client.listBusinesses()).rejects.toThrow(KEY_MESSAGE);
		expect(calls).toHaveLength(0);
	});

	it("refuses a key with spaces or line breaks", async () => {
		const client = new GradesClient(async () => ({ status: 200, json: {}, headers: {} }), "abc def", "x");
		await expect(client.rating(BIZ)).rejects.toBeInstanceOf(GradesError);
	});

	it("never puts the key in error messages", async () => {
		const { client } = mock([{ status: 500, json: { detail: "Server error." } }]);
		const err = await client.rating(BIZ).catch((e: unknown) => e as Error);
		expect(err).toBeInstanceOf(GradesError);
		expect(err.message).not.toContain(KEY);
		expect(err.message).toBe("Server error. (Grades.com, error 500)");
		expect(String(client)).toBe("GradesClient()");
	});

	it("explains a rejected key", async () => {
		const { client } = mock([{ status: 401, json: { title: "Unauthenticated" } }]);
		await expect(client.listBusinesses()).rejects.toThrow(/did not accept the API key/);
	});

	it("adds the Retry-After wait on 429", async () => {
		const { client } = mock([{ status: 429, json: null, headers: { "Retry-After": "30" } }]);
		await expect(client.rating(BIZ)).rejects.toThrow("Too many requests. Try again in 30 seconds. (Grades.com, error 429)");
	});

	it("turns network failures into a friendly message", async () => {
		const { client } = mock([new Error("ECONNRESET")]);
		await expect(client.rating(BIZ)).rejects.toThrow("Could not reach Grades.com. Check your connection and try again.");
	});

	it("rejects a success answer that is not a JSON object", async () => {
		const { client } = mock([{ status: 200, json: null }]);
		await expect(client.rating(BIZ)).rejects.toThrow(/could not read/);
	});

	it("only accepts a UUID as the business id", async () => {
		const { calls, client } = mock([]);
		await expect(client.reviews("../admin")).rejects.toThrow(/Choose a business first/);
		await expect(client.rating("")).rejects.toThrow(/Choose a business first/);
		expect(calls).toHaveLength(0);
	});
});

describe("listBusinesses", () => {
	it("maps rows and follows the cursor", async () => {
		const { calls, client } = mock([
			{ json: { data: [{ uuid: BIZ, name: "Bright Dental", location_nickname: "Midtown", address: { city: "New York" } }], meta: { next_cursor: "abc" } } },
			{ json: { data: [{ uuid: "not-a-uuid", name: "Bad" }, { uuid: "4b2551e3-0000-4000-8000-000000000002", name: "" }], meta: { next_cursor: null } } },
		]);
		const list = await client.listBusinesses();
		expect(list).toEqual([
			{ id: BIZ, name: "Bright Dental", location: "Midtown", city: "New York" },
			{ id: "4b2551e3-0000-4000-8000-000000000002", name: "Unnamed business", location: "", city: "" },
		]);
		expect(calls[1]!.url).toBe(`${BASE_URL}/companies?limit=100&cursor=abc`);
	});

	it("stops after the page limit", async () => {
		const page = { json: { data: [], meta: { next_cursor: "more" } } };
		const { calls, client } = mock([page, page, page]);
		await client.listBusinesses(2);
		expect(calls).toHaveLength(2);
	});
});

describe("reviews", () => {
	it("asks for the newest reviews with filters", async () => {
		const { calls, client } = mock([{ json: { data: [googleRow], meta: {} } }]);
		const reviews = await client.reviews(BIZ.toUpperCase(), { limit: 7, publishedFrom: "2026-12-21", publishedTo: "2026-12-27" });
		expect(calls[0]!.url).toBe(`${BASE_URL}/companies/${BIZ}/reviews?sort=newest&limit=7&published_from=2026-12-21&published_to=2026-12-27`);
		expect(reviews[0]).toMatchObject({ author: "Jane D.", siteName: "Google", rating: 5, text: "Great team.\nOn time.", reply: "Thank you, Jane!" });
	});

	it("clamps the limit to 1..100", async () => {
		const { calls, client } = mock([{ json: { data: [] } }, { json: { data: [] } }]);
		await client.reviews(BIZ, { limit: 500 });
		await client.reviews(BIZ, { limit: 0 });
		expect(calls[0]!.url).toContain("limit=100");
		expect(calls[1]!.url).toContain("limit=1");
	});

	it("drops text and reply of review sites that do not allow them here", () => {
		const review = toReview(withheldRow);
		expect(review.text).toBe("");
		expect(review.reply).toBe("");
		expect(review.note).toMatch(/does not allow showing this text/);
		expect(reviewMarkdown(review)).not.toContain("must never");
		expect(reviewMarkdown(review)).not.toContain("must not");
	});

	it("also withholds by collector id or claimed site", () => {
		expect(toReview({ ...googleRow, site: "direct", source: "yelp_apify" }).text).toBe("");
		expect(toReview({ ...googleRow, site: "direct", claimed_site: "yelp" }).text).toBe("");
		expect(toReview({ ...googleRow, site: "yelpish" }).text).not.toBe("");
	});

	it("keeps the API's own notice when text is withheld", () => {
		const review = toReview({ ...googleRow, text: null, text_notice: "Open the review on its site to read it." });
		expect(review.note).toBe("Open the review on its site to read it.");
		expect(reviewMarkdown(review)).toContain("*Open the review on its site to read it\\.*".replace("\\.", "."));
	});

	it("ignores links that are not https", () => {
		expect(toReview({ ...googleRow, external_url: "javascript:alert(1)" }).url).toBe("");
	});
});

describe("rating and period", () => {
	it("reads the overall stats", async () => {
		const { calls, client } = mock([{ json: { data: { total: 128, average_rating: 4.62, reviews_total: 134, computed_at: "2026-11-12T15:04:05Z" } } }]);
		const rating = await client.rating(BIZ);
		expect(calls[0]!.url).toBe(`${BASE_URL}/companies/${BIZ}/stats`);
		expect(rating).toEqual({ averageRating: 4.62, ratedTotal: 128, reviewsTotal: 134, computedAt: "2026-11-12T15:04:05Z" });
		expect(ratingLine("Bright Dental", rating)).toBe("Bright Dental: 4.6 out of 5, 134 reviews on Grades.com");
	});

	it("handles a business without reviews", async () => {
		const { client } = mock([{ json: { data: { total: 0, average_rating: null } } }]);
		const rating = await client.rating(BIZ);
		expect(ratingLine("New Shop", rating)).toBe("New Shop: no rating yet, 0 reviews on Grades.com");
		expect(ratingMarkdown("New Shop", rating, new Date(2026, 11, 28))).toBe("**New Shop: no rating yet, 0 reviews on Grades.com** (as of Dec 28, 2026)\n");
	});

	it("reads the period summary", async () => {
		const { calls, client } = mock([
			{
				json: {
					data: {
						from: "2026-12-21",
						to: "2026-12-27",
						total: 3,
						average_rating: 4.333,
						responded: 2,
						unanswered: 1,
						by_platform: [
							{ platform: "google", name: "Google", count: 2, average_rating: 5 },
							{ platform: "facebook", name: "Facebook", count: 1, average_rating: null },
							{ platform: "bbb", name: "BBB", count: 0 },
						],
					},
				},
			},
		]);
		const period = await client.period(BIZ, "2026-12-21", "2026-12-27");
		expect(calls[0]!.url).toBe(`${BASE_URL}/companies/${BIZ}/stats/period?from=2026-12-21&to=2026-12-27`);
		const md = digestMarkdown("Bright Dental", period, [toReview(googleRow)]);
		expect(md).toContain("## Weekly review digest: Bright Dental");
		expect(md).toContain("*Dec 21, 2026 to Dec 27, 2026, from Grades.com.*");
		expect(md).toContain("- New reviews: 3");
		expect(md).toContain("- Average rating: 4.3 out of 5");
		expect(md).toContain("- Still need a reply: 1");
		expect(md).toContain("- By site: Google 2 (5.0), Facebook 1");
		expect(md).not.toContain("BBB");
		expect(md).toContain("### ★★★★★ Jane D\\. on Google, Dec 20, 2026".replace("\\.", "."));
	});

	it("says so when the week had no reviews", () => {
		const md = digestMarkdown("Shop", { from: "2026-12-21", to: "2026-12-27", total: 0, averageRating: null, responded: 0, unanswered: 0, platforms: [] }, []);
		expect(md).toContain("No new reviews this week.");
		expect(md).toContain("- Average rating: no rating yet");
	});
});

describe("formatting", () => {
	it("formats dates and stars", () => {
		expect(shortDate("2026-12-05T01:00:00Z")).toBe("Dec 5, 2026");
		expect(shortDate("garbage")).toBe("garbage");
		expect(stars(4)).toBe("★★★★☆");
		expect(stars(null)).toBe("");
		expect(isoDate(new Date(2026, 0, 3))).toBe("2026-01-03");
		expect(lastSevenDays(new Date(2026, 0, 3))).toEqual({ from: "2025-12-28", to: "2026-01-03" });
	});

	it("makes customer text inert", () => {
		const out = cleanText("<script>x</script> [[Page]] ![[embed]] #tag {{query}} ((ref)) ==hi== %%c%% $x$");
		expect(out).not.toMatch(/<script>/);
		expect(out).toContain("&lt;script&gt;");
		expect(out).toContain("\\[\\[Page\\]\\]");
		expect(out).toContain("\\!\\[\\[embed\\]\\]");
		expect(out).toContain("\\#tag");
		expect(out).toContain("\\{\\{query\\}\\}");
		expect(out).toContain("\\(\\(ref\\)\\)");
		expect(out).toContain("\\=\\=hi\\=\\=");
		expect(out).toContain("\\%\\%c\\%\\%");
		expect(out).toContain("\\$x\\$");
	});

	it("quotes every line of a review and adds the link and reply", () => {
		const md = reviewMarkdown(toReview(googleRow));
		expect(md).toContain("> Great team.\n> On time.");
		expect(md).toContain("**Reply:** Thank you, Jane\\!");
		expect(md).toContain("[Open the review](https://maps.google.com/review/1)");
	});

	it("encodes parentheses and spaces in links", () => {
		const md = reviewMarkdown(toReview({ ...googleRow, external_url: "https://x.test/a (b)" }));
		expect(md).toContain("(https://x.test/a%20%28b%29)");
	});

	it("labels recommendations without stars", () => {
		const md = reviewMarkdown(toReview({ ...googleRow, rating: null, recommendation: "positive", source_name: "Facebook" }));
		expect(md).toContain("### Recommends Jane D. on Facebook");
	});

	it("builds the latest reviews block", () => {
		const today = new Date(2026, 11, 28);
		expect(latestReviewsMarkdown("Shop", [], today)).toBe("## Latest reviews: Shop\n\n*From Grades.com, Dec 28, 2026.*\n\nNo reviews yet.\n");
		const md = latestReviewsMarkdown("Shop", [toReview(googleRow), toReview(withheldRow)], today);
		expect(md.match(/^### /gm)).toHaveLength(2);
		expect(md).not.toContain("must never");
	});
});
