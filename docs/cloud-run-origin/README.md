# Staging at the Cloud Run address: frontend readiness (backend #784)

Branch `cloud-run-origin`, cut from `main` at `96aa23b`. Nothing here is merged, deployed
or switched on. Backend reference: PR #785 at `383d6487` (`docs/staging-same-origin-784.md`,
`src/http/staging-frontend.js`), and the Lead's review comment on #784.

## Result

One build now works at both addresses:

| Address | API calls go to | Outlook sign-in |
| --- | --- | --- |
| `https://bookmysku-staging-ob4uzid57a-el.a.run.app` | `/api/v1` on the same address | offered |
| `https://book-my-sku.vercel.app` (and any other address) | the address the build was made with (`VITE_API_BASE_URL`) | hidden |

Still open, and not for the frontend alone to decide: see [Open items](#open-items).

## What changed in the frontend

| Requirement | Change |
| --- | --- |
| Relative API on the exact Cloud Run address, absolute on Vercel | `src/services/apiOrigin.js` holds an exact list of addresses that share one origin with the API. `src/services/api.js` uses `/api/v1` there and `VITE_API_BASE_URL` everywhere else. No address is worked out from the address bar; an entry that is not a plain `https://host` is ignored. |
| Outlook controls only on the qualified address | `outlookSignInHere` in `src/services/mail.js`. Where the API is on another address, Connect Outlook, Connect personal Outlook, Reconnect and Check for replies are not shown. Existing accounts, Disconnect and SMTP stay. |
| Inline theme script | Moved to `public/static/theme-init.js` (served at `/static/theme-init.js`, a path the server already admits). `index.html` has no inline script. |
| Fonts | Inter is bundled (`src/assets/fonts/inter`): the same seven files and character ranges Google served, under the OFL licence. No request to `fonts.googleapis.com` or `fonts.gstatic.com`. |
| Blocked "code from text" | The form library (zod) tested whether it may build code from text. The server forbids that, so every page reported a blocked script. `src/services/zodSetup.js` tells it not to try. No `unsafe-eval` is needed. |
| Billing terms | New `/billing-terms` page. See below. |

`vercel.json`, the Vercel build and the deployment workflow are unchanged. No package was added.

### Billing terms: what the page shows

There is no approved terms text in either repository, so none was written. `BILLING_TERMS_VERSION`
is only the label `recurring-v1`; the terms a customer agrees to are the offer the server holds
(prices, durations, seats) and the consent line the server sends to Stripe.

The page shows that offer and nothing else:

- signed in, with an offer: the price phases from `GET /onboarding/journey` (the same component as
  the consent step, without the tick box) and the terms version;
- signed in, no offer: "There is no billing offer to show for this account right now.";
- signed out: a request to sign in. It no longer jumps to the sign-in page.

If a written terms document exists or is planned, its approved text has to come from the Lead; the
page is the place to put it.

## Configuration plan

Nothing below has been applied.

| Where | Setting | Value |
| --- | --- | --- |
| Vercel build | `VITE_API_BASE_URL` | Keep the current absolute staging API address. Do not set it to `/api/v1`. |
| Vercel build | `VITE_SAME_ORIGIN_API_ORIGINS` | Not needed: the Cloud Run address is the built-in default. Set it only to change or clear the list. |
| Vercel build | `VITE_MAIL_GRAPH_REDIRECT_PROFILE` | `web` (the default; nothing to set) |
| Vercel build | `VITE_MAIL_GRAPH_CONSUMER_REDIRECT_PROFILE` | `consumer-5de663d7-62d0-45ca-a4a9-d1eb5b3bce2a-send`, only when personal Outlook is approved |
| Vercel build | `VITE_MAIL_GRAPH_CONSUMER_READ_REDIRECT_PROFILE` | `consumer-23a2a0a2-f614-42df-ba92-39aae4275b50-read`, only when personal reply checking is approved |
| Vercel build | `VITE_MAIL_REPLY_REDIRECT_PROFILE` | Leave empty: work/school reply checking is not configured on the server |
| Supabase redirect allow-list | add | `https://bookmysku-staging-ob4uzid57a-el.a.run.app/auth/callback` and `https://bookmysku-staging-ob4uzid57a-el.a.run.app/reset-password`. Keep the Vercel entries. |

The profile ids are names, not secrets. Setting the two personal ids shows the personal Outlook
buttons on the Cloud Run address only; on Vercel they stay hidden.

## Page addresses

All 47 addresses the router knows were requested through the server's handler and answered
`200 text/html`: `/`, `/login`, `/register`, `/auth/callback`, `/reset-password`, `/forgot-password`,
`/continue`, `/assisted`, `/assisted/accept`, `/setup`, `/onboarding`, `/billing/return`,
`/billing-terms`, `/team/accept`, `/admin`, `/quote-preview`, `/inquiry-forms/<token>`,
`/organizations/<id>/inquiries/<id>`, and under `/app`: the home page, `leads`, `leads/<id>`,
`projects`, `projects/<reference>`, `clients`, `clients/<id>`, `clients/<id>/edit`, `suppliers`,
`suppliers/<id>`, `master-data`, `products`, `products/sage`, `products/<id>`, `products/<id>/edit`,
`integrations`, `integrations/email`, `integrations/email/complete`, `integrations/sage`,
`integrations/stripe/callback`, `invoice-payments/success`, `invoice-payments/cancel`,
`decoration-matrices`, `decoration-matrices/<id>`, `reports`, `reports/<id>`, `team`, `roles`, `billing`.

Unknown addresses answer JSON `404`; a write to a page address answers `404`; a wrong Host answers `404`.

## Built files

[build-manifest.txt](build-manifest.txt) lists every file of the tested build with its size and
the status and content type it got through the server's handler. All 197 files arrived complete.

| Folder | Files | Content type sent by Vercel | Bytes |
| --- | --- | --- | --- |
| `/` | `index.html` | `text/html; charset=utf-8` | 2,206 |
| `/assets/*.js` | 156 | `application/javascript; charset=utf-8` | 3,680,719 |
| `/assets/*.css` | 26 | `text/css; charset=utf-8` | 548,998 |
| `/assets/*.woff2` | 7 | `font/woff2` | 218,840 |
| `/static/theme-init.js` | 1 | `application/javascript; charset=utf-8` | 670 |
| `/favicon.svg`, `/icons.svg` | 2 | `image/svg+xml` | 14,577 |
| `/logos/*` | 3 PNG, 1 SVG | `image/png`, `image/svg+xml` | 142,828 |

No source maps, no JSON, no other file types. Every path is root-relative.

Two things the operator should know about Vercel as it is today:

- Every file is sent with `Cache-Control: public, max-age=0, must-revalidate`, and the server drops
  validators, so at the Cloud Run address each page load fetches every file again through Cloud Run.
  It works; it is slower and costs requests. A `headers` rule in `vercel.json` giving `/assets/*`
  a long `immutable` lifetime would fix it. Not done here, because it changes the Vercel site.
- Vercel answers a missing file with `index.html`. Through the server's handler that becomes `502`,
  not `404`. This happens for a browser that still holds an old page after a new Vercel release.

## Security rules (CSP)

What the server sends with every page, unchanged by this work:

```text
default-src 'self'; base-uri 'self'; font-src 'self' https: data:; form-action 'self';
frame-ancestors 'self'; img-src 'self' data:; object-src 'none'; script-src 'self';
script-src-attr 'none'; style-src 'self' https: 'unsafe-inline'; upgrade-insecure-requests;
connect-src 'self' <Supabase project origin>
```

Works as it is: all scripts, styles, fonts, icons, logos, API calls, sign-in, the QR code for
two-step sign-in (a `data:` image), file downloads and leaving for Stripe or Microsoft.
No script, style, font, frame or worker origin has to be added. No `unsafe-inline` script and no `unsafe-eval`.

Blocked today, measured in the browser (see [Test evidence](#test-evidence)):

The whole existing suite at the Cloud Run address produced 64 blocked loads, under two rules only.
The hosts in the test data stand for the real ones named in the next table.

| Rule | Blocked | Count | Pages |
| --- | --- | --- | --- |
| `img-src` | `blob:` pictures the app made itself | 18 | product list, product page, client notes |
| `img-src` | stored product pictures on the storage host | 30 | product list, product page, project products |
| `img-src` | SAGE catalogue pictures | 10 | SAGE catalogue, product page |
| `img-src` | a picture hosted on another website, inside a note | 1 | client notes |
| `connect-src` | reading a stored picture's bytes | 5 | client notes, product page, project products |

No script, style, font, frame or worker was blocked on any page.

Exact additions these need, for the Lead's CSP review. Nothing wider:

| Rule | Add | Why |
| --- | --- | --- |
| `img-src` | `blob:` | Previews of a picture just chosen or pasted, note pictures, mockup previews. The app makes these itself from bytes it already holds. |
| `img-src` | `https://storage.googleapis.com` | Product photos and other stored files shown from short-lived signed links. |
| `img-src` | `https://www.promoplace.com` | SAGE catalogue pictures (the only host the backend accepts for them). |
| `connect-src` | `https://storage.googleapis.com` | Note pictures and the mockup editor read a stored picture's bytes from its signed link. |

If staging's `FILES_LOCATIONS_JSON` has an R2 location, add that exact host
(`https://<account>.r2.cloudflarestorage.com`, as it appears in a signed link) to `img-src` and
`connect-src` too. The frontend cannot see which is configured.

Not recommended: notes may hold pictures hosted on any website. Showing those needs `img-src https:`.
Without it, such pictures do not show at the Cloud Run address; they still show on Vercel.

## Sign-in links, Stripe returns and public links

| Flow | Behaviour | Action |
| --- | --- | --- |
| Sign-up confirmation, password reset | Built from the address the person is on (`/auth/callback`, `/reset-password`). Checked at both addresses. | Add the two Cloud Run entries to the Supabase allow-list. |
| Session | Kept per address. Signing in on Vercel does not sign in on Cloud Run. No token is moved. | None. |
| Stripe Checkout, invoice payment, Stripe Connect | The return address is the server's own setting (`BILLING_SUCCESS_URL`, `BILLING_CANCEL_URL`, the Connect redirect), which is the Vercel site. Started at the Cloud Run address, they come back to Vercel, where the person may not be signed in and the remembered workspace is missing. | Start these on the Vercel site until the server's return addresses are reviewed. The frontend cannot change where Stripe returns. |
| Quote links, inquiry forms, invitations | Issued by the server for `APP_PUBLIC_URL` (Vercel). They open on Vercel and call the absolute API address, as before. | None. |
| The same links opened at the Cloud Run address | `/quote-preview` (secret stays in the `#` part) and `/inquiry-forms/<token>` open and call `/api/v1`. | None. |

For the log review: at the Cloud Run address the browser asks Cloud Run for `/auth/callback?code=…`
and `/reset-password?code=…` (one-time sign-in codes, useless without a second secret kept in the
browser) and for `/inquiry-forms/<token>` (the token is in the path). These reach Cloud Run's own
request log, like the Outlook return does.

## Test evidence

How: `tests/two-origins` runs one production build in a real browser (Edge) at both public names.
Both names are answered on this computer; nothing reached the live sites. The Cloud Run name is
answered by Express, `helmet()` and the backend's own `staging-frontend.js`, so the browser enforced
the server's real security rules.

The build used `VITE_API_BASE_URL=https://bookmysku-staging-647834327133.asia-south1.run.app/api/v1`,
as the Vercel build does.

### Checks written for this work (`tests/two-origins/two-origins.check.js`)

18 of 18 passed: 9 checks at each address.

| Check | Cloud Run | Vercel |
| --- | --- | --- |
| API calls | `https://bookmysku-staging-ob4uzid57a-el.a.run.app/api/v1/…`, with the bearer token | the absolute staging API address, with the bearer token |
| Outlook | Connect Outlook, Connect personal Outlook and Reconnect shown; the start call carries `Origin` = the Cloud Run address and leaves only for `login.microsoftonline.com` | none of the three shown; the account, Disconnect and SMTP still shown |
| Billing terms | offer shown, no tick box; signed out asks to sign in | same |
| Theme | a saved dark theme is on before the app loads; the page has no inline script | same |
| Fonts | Inter loaded from the page's own `/assets`; no request to Google | same |
| Password reset link | comes back to the Cloud Run address | comes back to the Vercel address |
| Blocked content on `/login`, `/register`, `/forgot-password`, `/billing-terms` | none | none |

Unit tests: `node --test tests/*.unit.js`, 64 of 64 passed (4 new, for the address list).

### The whole existing suite at both addresses

773 tests at each address, one run, 58.9 minutes.

| | Cloud Run | Vercel |
| --- | --- | --- |
| Passed | 719 | 746 |
| Failed | 54 | 27 |

What the failures are:

| Count | Where | Cause |
| --- | --- | --- |
| 21 | both | Not about the address. 13 load source files and only run on the dev server; the rest are older failures already known on `main` (one of them expects the test address `127.0.0.1` in the Stripe return address). |
| 23 | Cloud Run only | Pictures blocked by the server's rules, as listed under [Security rules](#security-rules-csp): client notes (2), mockups (4), product pictures and covers (10), project products (6), SAGE import (1). |
| 9 | Cloud Run only | Timing under load. Each passed when run again on its own. |
| 1 | Cloud Run only | `/inquiry-forms/not-a-real-link`: the server answers JSON `404` for an inquiry address that is not shaped like a real token, so the app's "This link doesn't work" page is not shown there. Server behaviour, by design. |
| 3 | Vercel only | Expected: the Outlook sign-in tests, because those buttons are now hidden on Vercel. |
| 2 | Vercel only | The browser hides the `X-Request-Id` and `Retry-After` response headers when the API is on another address, because the server's CORS setting does not expose them. True on the Vercel site before this work too. The real server also sends the reference in the body, so only the retry timing is affected. |
| 1 | Vercel only | A known timing failure (`reports.spec.js:144`). Passed when run again. |

In the normal setup (app and API on one local address, no server rules) the 23 picture tests, the
Outlook tests and the two header tests pass: 87 of 87 in a run of those files plus the new
`tests/billing-terms.spec.js`.

## Open items

1. Approved billing terms text, if any (see above).
2. CSP additions for stored pictures, previews and SAGE pictures. Until then those pictures do not
   show at the Cloud Run address.
3. The exact R2 host, if staging uses one.
4. Supabase allow-list entries for the Cloud Run address.
5. Stripe return addresses stay on Vercel.
6. Real Outlook sign-in was not run: no live OAuth without the Lead's approval and the log review.
7. The checks ran against the test build on this computer, not against the deployed Vercel build.
   After this branch is released on Vercel, its file list should be compared with the table above.
