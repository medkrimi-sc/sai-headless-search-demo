# SitecoreAI Headless Search Sandbox

A headless, multi-brand search demo powered by the **SitecoreAI Content SDK Search API** (`@sitecore-content-sdk/search`).

Switch between any number of customer/prospect SitecoreAI Search sources directly in the browser—complete with automatic brand logo & color theming, dynamic facets, adaptive JSON-LD card layouts (`Product`, `Event`, `Article`, `News`, `Page`), and a built-in prospect JSON feed & XML sitemap generator.

---

## Quick Start (Local)

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

> **No `.env.local` required** — you can configure and switch SitecoreAI Search sources directly in `/settings/` (stored in browser `localStorage`). Optional default env vars are documented in `.env.example`.

---

## How to Set Up a New Brand Demo

### Step 1: (Optional) Generate a Feed or Sitemap for a Prospect

If you don't already have a SitecoreAI Search Content Source indexed for the prospect:

1. Open **`/settings/`** and scroll to **Prospect feed & sitemap**.
2. Enter the prospect's **Website URL** (e.g. `https://www.example.com`).
3. Choose the **Content type** (`Products`, `Events`, `Blog / articles`, `News / press`, or `All pages`) and optional **Path filter** (e.g. `/events`).
4. Click **Preview** to verify the discovered items, then **Copy** either:
   - **JSON Feed URL**: `/api/feed/?url=https://www.example.com&type=events&limit=50`
   - **XML Sitemap URL**: `/api/sitemap/?url=https://www.example.com&type=events&limit=200`
5. Use that public URL (once deployed to Vercel) to create and crawl a new **SitecoreAI Search Content Source**.

What each feed item contains:

- **Always**: `url` (the page on the prospect's site), `title`, `description`, `image` and `contentType`. The image is the final public URL after redirects, checked to load; when a page has none, the site's default image is used.
- **When the page publishes structured data** (JSON-LD, microdata, or `product:*` / `article:*` meta tags): `structuredData` holds the page's main entity exactly as published, and `attributes` holds the same data flattened for index mapping, e.g. `sku`, `gtin13`, `brand`, `offers.price`, `offers.availability`, `aggregateRating.ratingValue`, product specs from `additionalProperty` (`Material`, `Weight`), or `headline`, `author`, `datePublished`, `articleSection`, `keywords` for content.
- **When it doesn't**: just the fields above, read from og tags, the page title and the first paragraph and image of the main content.

### Step 2: Connect the SitecoreAI Search Source in `/settings/`

1. Click the **gear icon** in the top-right header to open **`/settings/`**.
2. Click **`+ New source`** and fill in:
   - **Source name**: Display name shown in the header (e.g. `Acme Events` or `Contoso Catalog`).
   - **Sitecore Edge context ID**: Your SitecoreAI Experience Edge Context ID.
   - **Search source ID**: Your SitecoreAI Search Index / Source ID.
   - **Locale** *(optional)*: Leave blank for single-locale indexes, or set e.g. `en`.
3. Under **Brand appearance**:
   - Paste the customer's **Website URL** and click **Grab brand** to automatically pull their official logo and primary brand color (or set the Logo URL and color manually).
4. Click **Save as new source**.

### Step 3: Demo & Share

- **Home (`/`)**: Displays the customer's logo, brand title, hero search bar with inline autocomplete & instant previews, anonymised content blocks, and a **Recommended Products / Events / Articles / News** section whose heading, filter dropdowns, and card layouts adapt automatically to the active SitecoreAI Search source.
- **Search (`/search/`)**: Full faceted search with:
  - Nested `>` hierarchical facet trees (with OR semantics within a facet and AND across facets)
  - Per-facet autocomplete filter input (auto-expands parent branches and highlights matches)
  - Brand-colored keyword highlighting in results and removable keyword chip
  - Sort dropdown with automatic fallback if a field isn't sortable in the index
  - Optional **Search debug info** panel at the bottom (toggleable in `/settings/`)
- **Links**: every result, preview and card opens the page on the prospect's own site. Relative URLs in the index resolve against the source's **Website URL**.
- **Share with colleagues**: Click **Copy share link** in `/settings/` to generate a URL that preloads the source IDs, logo, and brand color in another browser.

---

## Deploying to Vercel

1. Import this repository in Vercel.
2. *(Optional)* Add default environment variables from `.env.example`:
   - `SITECORE_EDGE_CONTEXT_ID`
   - `SITECORE_SEARCH_INDEX_ID`
   - `SITECORE_SEARCH_LOCALE` (optional)
3. Deploy — `/api/feed/`, `/api/sitemap/`, `/api/search/`, and `/api/brand/` all run as serverless functions out of the box.

---

## Access gate

Every page and the search and brand APIs sit behind a sign-in page (`/access/`). Anyone who enters an email address on an allowed domain gets in for 30 days; everyone else is declined. `/api/feed/` and `/api/sitemap/` stay public so the SitecoreAI Search crawler can read them.

Every attempt, allowed or declined, and every sign-out is logged as one JSON line starting with `[access]`. On Vercel, open the project's **Logs** and search for `[access]`.

| Variable | Purpose |
| --- | --- |
| `ACCESS_SECRET` | Signs the session cookie. **Set this in production** (any long random string); without it, people are asked to sign in again whenever a new server instance starts. |
| `ACCESS_ALLOWED_DOMAINS` | Comma-separated email domains allowed in. Default `sitecore.com`. |
| `ACCESS_LOG_WEBHOOK_URL` | Optional. Each attempt is also POSTed here as JSON, with a `text` field, so a Slack incoming webhook, Zapier or Make can keep a running log. |
| `ACCESS_DISABLED` | `true` turns the gate off, e.g. for local development. |

The gate checks the email's domain only; it does not prove the person owns the address. It keeps casual visitors out of a demo, not a determined one.

---

## Pinned and boosted results

Search results placed by a rule get a badge (**Pinned · #1** or **Boosted**), a highlighted card, and a tooltip on hover or keyboard focus that explains why. The Search API doesn't say which results a rule placed, so the app works it out:

- **Pinned:** a pin rule shows its item for every query, so a search for a nonsense term returns only pinned items. One such probe per source (cached for a minute) lists them.
- **Boosted:** on the first page of a relevance-ranked search, a result whose title lacks the search term but that ranks above one whose title has it is marked as boosted. This is an inference; check it against the rules you set up.

To have the tooltip name the rule, add lines under **Rule names for the demo** in `/settings/`: `URL or title fragment = Rule name`, e.g. `/business/business-checking = Q4 business accounts campaign`. Start a line with `pin:` or `boost:` to badge a result the detection misses.

