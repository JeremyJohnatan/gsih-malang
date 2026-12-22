<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/514d8283-7db5-4e8a-97fd-28c328255d94

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Indonesian national holidays

The public calendar reads national holidays and collective leave from Google's
public "Hari libur di Indonesia" calendar. The server caches the feed for six
hours and uses the built-in 2026-2027 dates if Google is temporarily
unavailable; the calendar page indicates when it is using this fallback.
Booking submissions are checked against the same holiday calendar on the
server.

## Maintenance mode

To show the maintenance page while the Vercel deployment is still available,
add `VITE_MAINTENANCE_MODE` as an Environment Variable in Vercel and set it to
`true`, then redeploy. The public site will show the maintenance message and
API routes will return `503` responses (the health endpoint remains available).

To restore the site, set the variable to `false` or remove it, then redeploy
again. This does not work if the Vercel project itself is disabled or Vercel is
unavailable; that requires a separately hosted fallback page.
In the admin panel, a holiday can be marked operational; these exceptions are
saved with the hub settings and apply to public booking validation. Weekends
remain non-operational.
