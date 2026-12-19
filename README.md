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
In the admin panel, a holiday can be marked operational; these exceptions are
saved with the hub settings and apply to public booking validation. Weekends
remain non-operational.
