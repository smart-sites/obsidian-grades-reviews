import { Editor, Notice, Plugin, requestUrl } from "obsidian";
import {
	GradesClient,
	GradesError,
	digestMarkdown,
	latestReviewsMarkdown,
	lastSevenDays,
	ratingLine,
	ratingMarkdown,
	type HttpRequest,
	type HttpResponse,
} from "./core/grades";
import { BusinessPickerModal, GradesSettingTab } from "./settings";

export interface GradesSettings {
	/** Name of the secret in Obsidian's secret storage that holds the API key (not the key itself). */
	apiKeySecret: string;
	businessId: string;
	businessName: string;
	reviewCount: number;
}

const DEFAULT_SETTINGS: GradesSettings = {
	apiKeySecret: "",
	businessId: "",
	businessName: "",
	reviewCount: 5,
};

const USER_AGENT = "grades-reviews-note-plugin/1.0.0 (Obsidian)";

/** HTTP through Obsidian's requestUrl, which works on desktop and mobile. */
async function obsidianTransport(request: HttpRequest): Promise<HttpResponse> {
	const response = await requestUrl({
		url: request.url,
		method: request.method,
		headers: request.headers,
		throw: false,
	});
	let json: unknown = null;
	try {
		json = JSON.parse(response.text) as unknown;
	} catch {
		json = null;
	}
	return { status: response.status, json, headers: response.headers };
}

export default class GradesReviewsPlugin extends Plugin {
	settings: GradesSettings = { ...DEFAULT_SETTINGS };

	async onload(): Promise<void> {
		await this.loadSettings();
		this.addSettingTab(new GradesSettingTab(this.app, this));

		this.addCommand({
			id: "insert-latest-reviews",
			name: "Insert latest reviews",
			editorCallback: (editor) => this.insertLatest(editor),
		});
		this.addCommand({
			id: "insert-weekly-digest",
			name: "Insert weekly review digest",
			editorCallback: (editor) => this.insertDigest(editor),
		});
		this.addCommand({
			id: "insert-rating",
			name: "Insert rating and review count",
			editorCallback: (editor) => this.insertRating(editor),
		});
		this.addCommand({
			id: "show-rating",
			name: "Show rating and review count",
			callback: () => this.showRating(),
		});
		this.addCommand({
			id: "choose-business",
			name: "Choose business",
			callback: () => this.chooseBusiness(),
		});
	}

	async loadSettings(): Promise<void> {
		const saved = ((await this.loadData()) ?? {}) as Partial<GradesSettings>;
		this.settings = { ...DEFAULT_SETTINGS, ...saved };
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	client(): GradesClient {
		const name = this.settings.apiKeySecret;
		const key = name ? this.app.secretStorage.getSecret(name) : null;
		return new GradesClient(obsidianTransport, key, USER_AGENT);
	}

	private report(err: unknown): void {
		const message = err instanceof GradesError ? err.message : "Something went wrong. Please try again.";
		new Notice(`Grades.com: ${message}`, 8000);
		if (!(err instanceof GradesError)) console.error(err);
	}

	private async withBusiness(run: (id: string, name: string) => Promise<void>): Promise<void> {
		if (!this.settings.businessId) {
			new Notice("Grades.com: choose a business first.");
			this.chooseBusiness();
			return;
		}
		try {
			await run(this.settings.businessId, this.settings.businessName || "Business");
		} catch (err) {
			this.report(err);
		}
	}

	private insert(editor: Editor, markdown: string): void {
		const cursor = editor.getCursor();
		const before = cursor.ch > 0 ? "\n\n" : "";
		editor.replaceSelection(`${before}${markdown}`);
	}

	async insertLatest(editor: Editor): Promise<void> {
		await this.withBusiness(async (id, name) => {
			const reviews = await this.client().reviews(id, { limit: this.settings.reviewCount });
			this.insert(editor, latestReviewsMarkdown(name, reviews, new Date()));
		});
	}

	async insertDigest(editor: Editor): Promise<void> {
		await this.withBusiness(async (id, name) => {
			const { from, to } = lastSevenDays(new Date());
			const client = this.client();
			const period = await client.period(id, from, to);
			const reviews = await client.reviews(id, { limit: 20, publishedFrom: from, publishedTo: to });
			this.insert(editor, digestMarkdown(name, period, reviews));
		});
	}

	async insertRating(editor: Editor): Promise<void> {
		await this.withBusiness(async (id, name) => {
			const rating = await this.client().rating(id);
			this.insert(editor, ratingMarkdown(name, rating, new Date()));
		});
	}

	async showRating(): Promise<void> {
		await this.withBusiness(async (id, name) => {
			const rating = await this.client().rating(id);
			new Notice(ratingLine(name, rating), 8000);
		});
	}

	chooseBusiness(onChosen?: () => void): void {
		void (async () => {
			try {
				const businesses = await this.client().listBusinesses();
				if (!businesses.length) {
					new Notice("Grades.com: this API key cannot reach any business yet.");
					return;
				}
				new BusinessPickerModal(this.app, businesses, async (business) => {
					this.settings.businessId = business.id;
					this.settings.businessName = business.name;
					await this.saveSettings();
					new Notice(`Grades.com: using ${business.name}.`);
					onChosen?.();
				}).open();
			} catch (err) {
				this.report(err);
			}
		})();
	}
}
