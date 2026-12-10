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
- **Share with colleagues**: Click **Copy share link** in `/settings/` to generate a URL that preloads the source IDs, logo, and brand color in another browser.

---

## Deploying to Vercel

1. Import this repository in Vercel.
2. *(Optional)* Add default environment variables from `.env.example`:
   - `SITECORE_EDGE_CONTEXT_ID`
   - `SITECORE_SEARCH_INDEX_ID`
   - `SITECORE_SEARCH_LOCALE` (optional)
3. Deploy — `/api/feed/`, `/api/sitemap/`, `/api/search/`, and `/api/brand/` all run as serverless functions out of the box.
