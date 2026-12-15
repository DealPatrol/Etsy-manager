# Etsy Manager Pro

Dashboard for your Etsy shop **plus AI Studio** — AI mockups, listing videos, shop branding kits and photo edits that upload straight back to your listings.

| Page | URL | What it does |
|---|---|---|
| Dashboard | `/` | Analytics, pricing, SEO, forecasting (existing) |
| **AI Studio** | `/studio` | Create · Library · Listing mockup · Listing video · Shop Kit · Edit photo |

## AI Studio features

- **Create** — prompt box with photo attachments, ⚡ prompt enhancer (Claude), size presets (Etsy thumbnail 4:3, square, portrait, story, **Etsy banner 4:1**…), 1–4 variations, optional "AI-generated" label.
- **Quick actions** — Shop logo, Lifestyle scene, Holiday look, Upscale (2K).
- **Listing mockup** — pick a product photo (upload / Etsy listing / library), choose one of 8 scene styles or describe your own. The product is kept exactly as-is; only the scene changes.
- **Listing video** — slideshow video from a listing's photos, live preview, fade / slide / Ken Burns, title card, exports MP4 in the browser (free — no API cost) and uploads to the listing.
- **Shop Kit** — shop banner 3360×840, mini banner 1600×213, receipt banner 760×100, shop icon 500×500 and a logo, all cropped to Etsy's sizes, download as .zip.
- **Edit photo** — white background, cleanup, fix lighting, new background, remove object, recolor.
- **Library** — everything you make is saved in your browser (IndexedDB).
- **Send to Etsy** — any image goes onto a listing (choose photo position + alt text); videos too.

## Setup (10 minutes)

1. **Get a Gemini API key** (image model): https://aistudio.google.com/apikey → *Create API key*. Turn on billing in Google AI Studio so you aren't stuck on free-tier limits.
2. *(Optional)* **Anthropic API key** for the ⚡ prompt enhancer: https://console.anthropic.com → API Keys.
3. **Make up a studio access key** — any long random password. It stops strangers from spending your image credits.
4. In **Vercel → your project → Settings → Environment Variables**, add:

   | Name | Value |
   |---|---|
   | `ETSY_API_KEYSTRING` | your Etsy app keystring |
   | `ETSY_SHARED_SECRET` | your Etsy app shared secret |
   | `ETSY_REDIRECT_URI` | `https://YOUR-DOMAIN/` |
   | `GEMINI_API_KEY` | from step 1 |
   | `STUDIO_ACCESS_KEY` | from step 3 |
   | `ANTHROPIC_API_KEY` | from step 2 (optional) |
   | `GEMINI_IMAGE_MODEL` | optional, default `gemini-nano-banana-2.1` |

5. In **etsy.com/developers → your app → Edit**, add **both** callback URLs:
   - `https://YOUR-DOMAIN/`
   - `https://YOUR-DOMAIN/studio`
6. **Redeploy** (Vercel → Deployments → ⋯ → Redeploy).
7. Open `https://YOUR-DOMAIN/studio`, paste your studio access key when asked, click **Connect Etsy**.

## Run locally

```bash
npm install
npm run dev:mock      # free placeholder images, access key: dev
# or with real keys in a .env file:
npm run dev           # http://localhost:3000/studio
```

## Costs

- Images: Gemini image models are billed per image by Google (check https://ai.google.dev/gemini-api/docs/pricing). Upscale and Shop Kit banners use 2K output, which costs more than 1K.
- Listing videos are rendered in your browser — no API cost.
- Prompt enhancer: a few hundred Claude tokens per image when ⚡ is on.

## Files

```
studio.html              AI Studio page
studio/app.js            UI (vanilla JS, no build step)
studio/presets.js        every prompt template + size list — edit wording here
studio/video.js          slideshow renderer + MP4 export
studio/lib.js            API client, Etsy OAuth (PKCE), IndexedDB library, image helpers
api/studio/generate.js   Gemini image generation / editing
api/etsy/listings.js     your shop's listings + photos
api/etsy/listing-media.js upload image/video to a listing
api/etsy/image.js        Etsy photo proxy (etsystatic.com only)
api/etsy/config.js       public OAuth client id
api/token.js             Etsy OAuth token exchange / refresh
scripts/dev-server.mjs   local server (no Vercel CLI needed)
```

## Known limits

- Vercel caps requests at 4.5 MB, so uploads are downscaled to 1600px and videos are encoded at ~3 MB.
- Library lives in one browser. Clearing site data deletes it.
- The dashboard's email/password login (`/api/auth`) keeps users in memory, so accounts disappear when Vercel recycles the function. Move it to Supabase before letting other people sign up.
