# Assistant production smoke checklist

The unit and synthetic route suites are run by GitHub Actions. The opt-in live smoke CLI additionally checks the actual API, public catalogue, grounded itinerary, protected guest operations, valid/invalid party counts, quote cards and conversation ownership without logging in, holding seats, booking, applying real coupons or performing payments/refunds.

Run against a local test environment first:

```bash
node server/scripts/assistantSmoke.mjs --api http://127.0.0.1:4000/api
```

For an explicitly authorized remote deployment, supply the actual API base and the frontend origin:

```bash
node server/scripts/assistantSmoke.mjs --api https://YOUR_API_HOST/api --origin https://YOUR_WEB_HOST --allow-live
```

The defaults select the existing published Kedarnath and Pink City fixture slugs; use `--tour-slug` and `--compare-slug` for equivalent published fixtures in staging. The script fetches current catalogue facts rather than relying on a frozen price or itinerary. It creates synthetic guest conversations which may be retained by the server. Keep traffic small (at least five seconds between chat turns) and never use it for load testing. Guest credentials remain in process memory and are not printed. Do not run the smoke script in unattended CI against production. It reports only assertions, safe status and timing. A nonzero exit means not all assertions passed.

Manual release gates: physical Android/iOS soft keyboard open/close, screen reader and touch controls; test-account sign-in/logout and owned booking history; sandbox Razorpay signature, successful/failed/duplicate/cancelled payment, concurrent seat-hold and expiry/release; deployment provider/embedding configuration, rate limits and monitoring. Use synthetic/staging records. Verify current runtime health separately; the public health route does not guarantee embedding-service availability.
