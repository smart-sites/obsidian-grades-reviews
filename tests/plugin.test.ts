import { beforeEach, describe, expect, it, vi } from "vitest";

// A small stand-in for the parts of the Obsidian API the plugin touches.
const notices: string[] = [];
const requests: Array<Record<string, unknown>> = [];
let nextResponses: Array<{ status: number; text: string; headers?: Record<string, string> }> = [];

vi.mock("obsidian", () => {
	class Plugin {
		app: unknown;
		commands: Array<Record<string, unknown>> = [];
		data: unknown = null;
		constructor(app: unknown) {
			this.app = app;
		}
		addCommand(cmd: Record<string, unknown>) {
			this.commands.push(cmd);
		}
		addSettingTab() {}
		async loadData() {
			return this.data;
		}
		async saveData(d: unknown) {
			this.data = d;
		}
	}
	class PluginSettingTab {}
	class SuggestModal {
		setPlaceholder() {}
		open() {}
	}
	class Notice {
		constructor(message: string) {
			notices.push(message);
		}
	}
	return {
		Plugin,
		PluginSettingTab,
		SuggestModal,
		Notice,
		requestUrl: async (req: Record<string, unknown>) => {
			requests.push(req);
			const next = nextResponses.shift();
			if (!next) throw new Error("no response");
			return { status: next.status, text: next.text, headers: next.headers ?? {} };
		},
	};
});

const { default: GradesReviewsPlugin } = await import("../src/main");

const BIZ = "4b2551e3-0000-4000-8000-000000000001";

function makeEditor(ch = 0) {
	const inserted: string[] = [];
	return {
		inserted,
		getCursor: () => ({ line: 0, ch }),
		replaceSelection: (text: string) => inserted.push(text),
	};
}

async function makePlugin(secret: string | null = "gk_test_key") {
	const app = { secretStorage: { getSecret: vi.fn(() => secret) } };
	const plugin = new GradesReviewsPlugin(app as never, {} as never) as InstanceType<typeof GradesReviewsPlugin> & {
		commands: Array<Record<string, unknown>>;
		data: unknown;
	};
	plugin.data = { apiKeySecret: "grades", businessId: BIZ, businessName: "Bright Dental" };
	await plugin.onload();
	return { plugin, app };
}

beforeEach(() => {
	notices.length = 0;
	requests.length = 0;
	nextResponses = [];
});

describe("plugin", () => {
	it("registers the commands without default hotkeys or plugin id prefixes", async () => {
		const { plugin } = await makePlugin();
		const ids = plugin.commands.map((c) => c.id);
		expect(ids).toEqual(["insert-latest-reviews", "insert-weekly-digest", "insert-rating", "show-rating", "choose-business"]);
		expect(plugin.commands.every((c) => !("hotkeys" in c))).toBe(true);
	});

	it("inserts the latest reviews at the cursor through requestUrl", async () => {
		const { plugin, app } = await makePlugin();
		nextResponses.push({
			status: 200,
			text: JSON.stringify({ data: [{ uuid: "r1", site: "google", source_name: "Google", rating: 4, author: "Ana", text: "Nice.", published_at: "2026-12-26" }] }),
		});
		const editor = makeEditor();
		await plugin.insertLatest(editor as never);
		expect(app.secretStorage.getSecret).toHaveBeenCalledWith("grades");
		expect(requests[0]).toMatchObject({ method: "GET", throw: false, url: `https://app.grades.com/api/v1/companies/${BIZ}/reviews?sort=newest&limit=5` });
		expect((requests[0]!.headers as Record<string, string>).Authorization).toBe("Bearer gk_test_key");
		expect(editor.inserted[0]).toContain("## Latest reviews: Bright Dental");
		expect(editor.inserted[0]).toContain("### ★★★★☆ Ana on Google, Dec 26, 2026");
	});

	it("starts on a new paragraph when the cursor is mid-line", async () => {
		const { plugin } = await makePlugin();
		nextResponses.push({ status: 200, text: JSON.stringify({ data: { total: 10, average_rating: 4.9, reviews_total: 12 } }) });
		const editor = makeEditor(5);
		await plugin.insertRating(editor as never);
		expect(editor.inserted[0]!.startsWith("\n\n**Bright Dental: 4.9 out of 5, 12 reviews on Grades.com**")).toBe(true);
	});

	it("inserts the weekly digest from two calls", async () => {
		const { plugin } = await makePlugin();
		nextResponses.push({ status: 200, text: JSON.stringify({ data: { total: 1, average_rating: 5, responded: 1, unanswered: 0, by_platform: [] } }) });
		nextResponses.push({ status: 200, text: JSON.stringify({ data: [] }) });
		const editor = makeEditor();
		await plugin.insertDigest(editor as never);
		expect(requests[0]!.url).toMatch(/\/stats\/period\?from=\d{4}-\d{2}-\d{2}&to=\d{4}-\d{2}-\d{2}$/);
		expect(requests[1]!.url).toMatch(/\/reviews\?sort=newest&limit=20&published_from=/);
		expect(editor.inserted[0]).toContain("## Weekly review digest: Bright Dental");
	});

	it("shows the rating in a notice", async () => {
		const { plugin } = await makePlugin();
		nextResponses.push({ status: 200, text: JSON.stringify({ data: { total: 1, average_rating: 5, reviews_total: 1 } }) });
		await plugin.showRating();
		expect(notices).toEqual(["Bright Dental: 5.0 out of 5, 1 review on Grades.com"]);
	});

	it("shows a friendly notice and inserts nothing when the key is missing", async () => {
		const { plugin } = await makePlugin(null);
		const editor = makeEditor();
		await plugin.insertLatest(editor as never);
		expect(requests).toHaveLength(0);
		expect(editor.inserted).toHaveLength(0);
		expect(notices[0]).toMatch(/^Grades\.com: Add your Grades\.com API key/);
	});

	it("shows the API error and inserts nothing on failure", async () => {
		const { plugin } = await makePlugin();
		nextResponses.push({ status: 403, text: JSON.stringify({ detail: "Your plan does not include this." }) });
		const editor = makeEditor();
		await plugin.insertLatest(editor as never);
		expect(editor.inserted).toHaveLength(0);
		expect(notices[0]).toBe("Grades.com: Your plan does not include this. (Grades.com, error 403)");
	});

	it("handles a body that is not JSON", async () => {
		const { plugin } = await makePlugin();
		nextResponses.push({ status: 502, text: "<html>Bad gateway</html>" });
		await plugin.showRating();
		expect(notices[0]).toBe("Grades.com: The request did not work. (Grades.com, error 502)");
	});
});
