import { App, PluginSettingTab, SuggestModal, type SettingDefinitionItem } from "obsidian";
import { KEY_URL, businessLabel, type Business } from "./core/grades";
import type GradesReviewsPlugin from "./main";

export class BusinessPickerModal extends SuggestModal<Business> {
	private readonly businesses: Business[];
	private readonly onChoose: (business: Business) => void | Promise<void>;

	constructor(app: App, businesses: Business[], onChoose: (business: Business) => void | Promise<void>) {
		super(app);
		this.businesses = businesses;
		this.onChoose = onChoose;
		this.setPlaceholder("Type to find a business");
	}

	getSuggestions(query: string): Business[] {
		const q = query.trim().toLowerCase();
		return this.businesses.filter((b) => !q || `${b.name} ${b.location} ${b.city}`.toLowerCase().includes(q));
	}

	renderSuggestion(business: Business, el: HTMLElement): void {
		el.createDiv({ text: business.name });
		const extra = [business.location, business.city].filter((part) => part && part !== business.name).join(", ");
		if (extra) el.createEl("small", { text: extra, cls: "grades-reviews-muted" });
	}

	onChooseSuggestion(business: Business): void {
		void this.onChoose({ ...business, name: businessLabel(business) });
	}
}

export class GradesSettingTab extends PluginSettingTab {
	private readonly plugin: GradesReviewsPlugin;

	constructor(app: App, plugin: GradesReviewsPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const keyDesc = createFragment((frag) => {
			frag.appendText("Pick or create a secret that holds your Grades.com API key. Create a key in the Grades.com dashboard at ");
			frag.createEl("a", { text: KEY_URL, href: KEY_URL });
			frag.appendText(". The key stays in Obsidian's secret storage on this device; the plugin settings file keeps only the secret's name.");
		});
		return [
			{
				name: "API key",
				desc: keyDesc,
				aliases: ["Grades.com", "token", "secret"],
				control: { type: "secret", key: "apiKeySecret" },
			},
			{
				name: "Business",
				desc: this.plugin.settings.businessName ? `Using ${this.plugin.settings.businessName}. Select to change.` : "No business chosen yet. Select to choose one.",
				aliases: ["Choose business", "location"],
				action: () => this.plugin.chooseBusiness(() => this.update()),
			},
			{
				name: "Reviews to insert",
				desc: "How many of the newest reviews the latest reviews command adds, 1 to 50.",
				control: { type: "slider", key: "reviewCount", min: 1, max: 50, step: 1, defaultValue: 5 },
			},
		];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === "apiKeySecret" && typeof value === "string") this.plugin.settings.apiKeySecret = value;
		if (key === "reviewCount" && typeof value === "number") this.plugin.settings.reviewCount = Math.min(50, Math.max(1, Math.round(value)));
		await this.plugin.saveSettings();
	}
}
