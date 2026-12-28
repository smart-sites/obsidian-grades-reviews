# Grades.com Reviews for Obsidian

Insert a business's latest customer reviews, a weekly review digest, or its rating and review count into any Obsidian note. The reviews come from [Grades.com](https://www.grades.com), the review management platform that collects a business's Google reviews and reviews from other review sites in one place.

Use it for weekly team notes, client meeting notes, location reports or a running log of what customers say.

> **Account and payment required.** This plugin needs a Grades.com account and a Grades.com API key. Grades.com is a paid service: new accounts get a 14-day free trial, then plans start at $29 per location per month ([pricing](https://www.grades.com/pricing)).
>
> **Network use.** The plugin connects to one remote service, the Grades.com Reviews API at `https://app.grades.com`, over HTTPS. It sends your API key with each request to read your businesses, reviews and review totals. It sends nothing else, has no telemetry and makes no request until you run one of its commands or open the business picker.

## Commands

Open the command palette and type "Grades.com".

| Command | What it does |
|---|---|
| Insert latest reviews | Adds the newest reviews of your business at the cursor: stars, author, review site, date, review text, your reply and a link to the review. Choose how many (1 to 50) in the settings. |
| Insert weekly review digest | Adds a summary of the last seven days: new reviews, average rating, replied and still waiting for a reply, counts per review site, then the week's reviews. |
| Insert rating and review count | Adds one line such as **Bright Dental: 4.8 out of 5, 312 reviews on Grades.com** (as of Dec 28, 2026). |
| Show rating and review count | Shows the same line in a notice without changing the note. |
| Choose business | Picks the business (location) the other commands use. |

The plugin only reads. It never posts, replies, deletes or sends anything.

## Setup

1. Sign in to Grades.com and open [my.grades.com/connect](https://my.grades.com/connect). Create an API key with the scopes `companies:read` and `reviews:read`.
2. In Obsidian, open **Settings > Community plugins > Grades.com Reviews**.
3. Under **API key**, create a secret and paste the key into it (or pick an existing secret).
4. Select **Business** and pick the business you want. If your key reaches several locations, type to search them.

### Where the API key is stored

The key is kept in Obsidian's secret storage (Obsidian 1.13.2 or later), which is stored locally on this device for this vault. The plugin's own settings file, `.obsidian/plugins/grades-reviews/data.json`, holds only the name of that secret, the chosen business ID and name, and the number of reviews to insert. The key is not written into your notes and is never shown in error messages.

## Example

```markdown
## Latest reviews: Bright Dental

*From Grades.com, Dec 28, 2026.*

### ★★★★★ Jane D. on Google, Dec 20, 2026

> The whole team made my cleaning painless. Booking online took a minute and they ran right on time.

**Reply:** Thank you, Jane\! We are glad the visit felt easy.

[Open the review](https://...)
```

Customer text is inserted as plain quoted text: HTML, links, embeds, tags and block references inside a review are escaped so they do nothing in your vault.

## Good to know

- Some review sites do not allow their review text to be shown in other apps. Those reviews are still listed with their rating and a short note in place of the text, plus a link to read it on the site.
- Dates use your computer's time zone for the weekly digest. Review totals follow the business's time zone in Grades.com.
- The plugin works on desktop and mobile.

## Development

```bash
npm install
npm test        # unit tests with mocked HTTP responses
npm run lint    # eslint-plugin-obsidianmd
npm run build   # writes main.js
```

To try a local build, copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/grades-reviews/` and enable the plugin.

## More

- Grades.com: https://www.grades.com
- Reviews API docs: https://app.grades.com/openapi.json
- Other Grades.com integrations: https://www.grades.com/integrations
- Help: support@grades.com

This plugin is made by Grades.com and is not affiliated with or endorsed by Obsidian.

## License

[MIT](LICENSE)
