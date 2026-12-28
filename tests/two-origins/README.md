# One build at two addresses

These checks run one production build in a real browser at both public addresses:

- `https://book-my-sku.vercel.app` (the standalone Vercel site)
- `https://bookmysku-staging-ob4uzid57a-el.a.run.app` (Cloud Run serving the app and the API)

Nothing reaches the live sites. The browser is told to send both names to this
computer, and every other name to nowhere. `harness.mjs` answers them:

- the Vercel name with the built files, the way `vercel.json` serves them;
- the Cloud Run name with Express, `helmet()` and the backend's own
  `src/http/staging-frontend.js`, so the page gets the server's real security headers.

API calls are answered by each test, as in the rest of the suite.

## Run it

You need the backend repository checked out at a commit that has
`src/http/staging-frontend.js` (backend #784), with its packages installed.

```sh
# 1. Build the way Vercel does: the absolute API address, plus the test sign-in values.
VITE_API_BASE_URL=https://bookmysku-staging-647834327133.asia-south1.run.app/api/v1 \
VITE_SUPABASE_URL=https://registration-test.supabase.co \
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_browser_test_key \
VITE_REGISTRATION_HOOK_ENABLED=true VITE_REGISTRATION_TERMS_VERSION=v2 \
VITE_MAIL_GRAPH_CONSUMER_REDIRECT_PROFILE=consumer-11111111-2222-4333-8444-555555555555-web \
VITE_MAIL_REPLY_REDIRECT_PROFILE=read-web \
VITE_MAIL_GRAPH_CONSUMER_READ_REDIRECT_PROFILE=consumer-66666666-7777-4888-8999-000000000000-read \
npx vite build --outDir /tmp/two-origins/dist

# 2. A throwaway certificate for the two names.
openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj "/CN=two-origins" \
  -keyout /tmp/two-origins/key.pem -out /tmp/two-origins/cert.pem \
  -addext "subjectAltName=DNS:bookmysku-staging-ob4uzid57a-el.a.run.app,DNS:book-my-sku.vercel.app"

# 3. Start the stand-ins (ports 5601 to 5603) and leave them running.
BACKEND_DIR=/path/to/bookMySKU DIST_DIR=/tmp/two-origins/dist \
TLS_DIR=/tmp/two-origins LOG_DIR=/tmp/two-origins/logs node tests/two-origins/harness.mjs

# 4. The checks in this folder, at both addresses.
npx playwright test -c tests/two-origins/playwright.config.js

# Or the whole existing suite at both addresses.
TWO_ORIGIN_SUITE=1 npx playwright test -c tests/two-origins/playwright.config.js
```

`TWO_ORIGIN_BROWSER=msedge` uses Edge instead of Chrome.

`LOG_DIR/csp.jsonl` lists everything the browser blocked at the Cloud Run address
(page, rule, what was blocked). `cloudrun.jsonl` and `vercel.jsonl` list each file served.
