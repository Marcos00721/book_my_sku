# Frontend integration

Current permission integration follows backend `87186e0`, including the four-action RBAC change `7502395` (#235). Start future contract reviews at its maintained `docs/frontend-handoff.md`; module code and contracts outrank older checklist status. The initial integration used `4ec7a4f`. The `promoxcrm-webapp-prod` checkout supplies UI references for client/supplier details, product attributes and price tabs, and decoration matrix tables. The frontend uses the current backend's authentication, permissions, financial contracts and endpoint shapes.

## Current frontend update

- Standard plan: `/admin?section=plan` shows the current monthly USD seat price, version/date and paginated commercial audit history with before/after prices and reasons. The new-version dialog accepts dollars, converts exactly to integer cents, requires a reason and preserves revision/idempotency guards. Conflicts load the latest plan while retaining the draft; uncertain saves lock edits and retry the same request. Successful creation refreshes the current plan and history. Existing offer snapshots retain their agreed pricing.
- Clients: normalized prefix search and lifecycle filters; stable codes and account labels; optional website/industry through client-specific lookups; advisory duplicates; contact archive/restore and separate primary/billing defaults; canonical address geography/readiness; relationship, scoped manager selection, rich-text profile notes and protected activity. Add/Edit send optional `notes` with the client POST/PATCH, read it from the client response, preserve omitted values and clear with null. These screens do not call the separate notes API. The backend change requires the reviewed `client-notes-v1` schema release and backend deployment; legacy separate notes/history are retained without automatic conversion.
- Suppliers: codes and exact-code search, three independent capabilities including Fulfillment, optional profile fields, advisory duplicates, protected activity, required contact email and responsibilities, canonical addresses including Receiving, paginated default selection and explicit atomic child-create/default intent. Restore never reinstates old defaults.
- Products: `/app/products` and `/app/products/:productId` provide supplier-linked drafts, status/search filters, details/edit/copy/archive/restore and protected activity. Supplier selection is immutable on edit; copying requests a destination and a new explicit supplier item code or null. Leading zeros/case are preserved. Configuration supports explicit single/variant modes and selected combinations with units. Only owners with product edit access can activate eligible drafts. Active configuration changes require archive/restore.
- Variant setup uses separate Color and Size inputs with Add buttons, removable values and case-insensitive duplicate checks. Empty lists save a standard product; typed values are included on save. Existing IDs and supplier identification are preserved. Combinations are selected explicitly, with optional part code/packaging collapsed by default. Products with other dimensions retain their existing editor. These screens use the existing backend configuration/variant commands; no pricing contract changes.
- Product images: creation includes an optional cover image picker with preview, removal and JPG/PNG/WebP validation (10 MB maximum). With product edit permission, saving creates the draft, uploads the selected image and associates it as the cover. A failed upload preserves the created product and supports retry or continuing to its detail page; retries resume the same operation without creating another product. The image library uses original-byte SHA-256 reservation and authenticated binary upload, explicit product/variant association, inherited primary images and short-lived private display links held only in memory. Disabled storage displays its rollout state. Uncertain retries retain the same reservation and bytes.
- Product pricing: persisted USD schedules, exact decimal strings, sale-only editing without cost access, immutable publications with explicit interval replacement and source-pinned goods previews. Confidential costs/profit require current Organization Owner status plus Products View; cost-bearing writes also require Products Edit. Prices are computed by the backend.
- Master Data: four workspace category tabs including decoration locations, owner mutations and protected activity/history; platform saved drafts, capacity checks, reviewed active-content publication comparisons, historical three-category versions and audit evidence. Publication affects future onboarding only. Existing copies and pinned onboarding are preserved.
- Decoration matrices: `/app/decoration-matrices` provides owner-only definition editing, quantity/parameter ranges, nullable rates, overlap checks, copy/publish/archive/restore, protected history and immutable versions. Definitions do not trigger decoration calculation or product defaults.
- Setup: `/setup` uses one canonical `/onboarding/journey` read for routing, billing, offers and assisted-owner state. Opening the company editor makes one `GET /onboarding/setup` to load current values and the authoritative revision; `PATCH` uses that revision and subsequent save responses. Requests carry bearer authentication and JSON with `withCredentials: false`. There are no duplicate `/onboarding/me`, `/assisted` or billing/offer reads. Country/state pickers still load their reference data. Finish adopts its resulting journey; reconciliation/conflict review may explicitly reload setup. Prepare/Activate/Start follow server `nextAction`; waiting states poll reads with bounded backoff without billing reconciliation writes. Company addresses send `stateCode` and omit `region`. Saves/Finish share account-scoped Web Locks and preserve drafts on conflicts or transient status failures; provisioning locks pause edits without discarding entered values. Authorization failures clear the displayed snapshot. Subscription consent stays explicit and separate from Finish, including after interrupted completion. Version-2 billing retains explicit cancellation before access with its invoice/recovery consequences.
- Shared dialogs guard dirty drafts on close, navigation and workspace switches. Uncertain business mutations retain their exact operation/body and offer an explicit retry. Revision review preserves entered values before using a current revision.

With assisted onboarding enabled, accepted organization owners can revisit company setup after activation without being sent through a regular owner application or ordinary subscription flow. Explicit editing can reopen completed, unlocked progress; locked provisioning remains read-only. This path has a separate mocked browser check with the rollout enabled.

Setup progress marks Payment complete only when the server returns `billingEligible: true`. Support blocks, saved cards, pending Checkout and workspace preparation alone do not confirm payment. A verified payment displays the existing confetti celebration, then advances automatically to Workspace after 2.2 seconds (immediately with reduced motion). The app opens only when the journey allows it. The `payment=success` return flag never confirms payment; when the journey already exposes an active workspace and omits billing, setup makes one owner billing-status read before celebrating. The support notice preserves saved company details without claiming an unconfirmed payment exists.

For version-2 onboarding, the company form displays the current offer and recurring terms before **Finish setup and continue to payment**. After explicit consent, that one action saves/completes the company record, follows preparation, and opens the verified Stripe Checkout URL automatically. A separate payment-link click is unnecessary. Partial draft autosaves never navigate. The accepted revision and terms version are compared with the post-completion journey; changed terms require fresh consent. Interrupted Checkout retries retain the original body/key. The redirect intent stays in memory and is discarded on reload/account change; return flags never create consent or payment evidence.

If an existing card-setup request is already pending when the owner finishes company setup, the continuation resumes that original Checkout after its waiting period and opens the returned verified URL automatically. It does not create a replacement. On provider errors the user can retry the same continuation or return to billing. Already-saved cards bypass Checkout and show the separate **Start subscription** confirmation. Provider verification and final workspace authorization follow; the journey opens the active workspace or offers **Activate workspace** when required. A prepared workspace alone does not grant access. Trial offers still require card setup.

`checkout_creating` with `wait_billing` means the admitted Checkout operation is pending. Ordinary journey reads do not execute that operation. The UI explains the current phase and keeps automatic status reads bounded. Without an active Finish continuation, **Resume existing Checkout** remains available after the two-minute operation window and any later server retry deadline. The owner recovery POST uses `{}` and returns only a verified original Checkout/invoice link. HTTP Retry-After is honored; support-required recovery stops payment prompts. Polling keeps one owner per account across tabs, stops after six checks per phase, and can be restarted by an explicit status check. Subscription Start always requires its own consent and click.

## Super Admin and workspace access

Super Admin is resolved only by `/admin/me`, with the existing TOTP challenge for `ADMIN_MFA_REQUIRED`. Administration is rendered only for a verified `super_admin` response. Normal workspace navigation does not advertise platform administration. Platform templates/history stay under `/admin`; Super Admin status never creates a tenant membership or bypasses workspace access.

Workspace owners manage their own team, roles and billing. Module permissions use **View, Add, Edit, Delete** (`.view`, `.add`, `.edit`, `.delete`). At the user's request, effective grants from staging also map explicit `clients.create`, `contacts.create`, `suppliers.create`, `products.create`, `inquiries.create` and `projects.create` to their corresponding `.add` action. Each still requires scope `none`; ownership alone never supplies a missing grant. Other old granular permissions remain unsupported. This adapter applies to effective grants only; role/catalog writes retain the current contract. View includes history/activity/pricing reads, Add includes creation/copy, Edit includes restore/assignment/pricing publication, and Delete includes supported archive/cancellation. Modules expose only implemented actions. Master Data reads require enabled `master_data.view`; writes, workspace history and decoration matrices remain owner-only. Product activation additionally requires ownership. All business writes also require current server `writesAllowed`; restricted billing preserves authorized reads. API authorization remains authoritative after every request/retry.

`src/services/permissions.js` is the shared frontend policy behind `workspace.can`, `canWrite`, `canVisit` and `canViewCosts`. Sidebar/search, overview destinations and direct URL guards share that policy; denied routes do not mount their data readers. Unauthorized actions, Contacts tabs and creation menus are hidden. Catalog forms expose only current supported actions/scopes. No owner or role-name fallback bypasses disabled module grants. Permissions refresh on focus, permission errors and once per visible minute. Effective authority changes discard open forms and use a fresh Redux cache; accounts and workspaces never share those caches. These frontend checks guide the UI; the backend continues to authorize every request. This change does not deploy the backend, convert old grants or reset an old database.

## Screens and contracts

Projects: `/app/projects` integrates the backend Project draft directory with name/reference-prefix search, client and owner filters, newest-first cursor pagination, refresh, loading/error/empty states and an Add Project dialog. Each filter change resets the actor/workspace/filter-bound cursor. Client filters include archived clients; creation accepts active eligible clients only. Owner options use `purpose=project` and `limit=50`, and optional creation assignments also supply the selected `clientId`. No directory search or cursor fields are sent to the assignment endpoint. Client and owner filters require their respective Clients View and Projects Edit capabilities. A view-only Project reader never mounts those directory readers without the corresponding permission.

Add Project requires Projects Add and Clients View, plus current workspace write access. It sends only `clientId`, `name` and explicitly entered optional `brief`, `requestedInHandsDate`, `contactId` and assignments. Contacts require Contacts View; explicit team assignments require Projects Edit. Empty optional values are omitted, the owner defaults to the caller, and no price, status, product or quantity is submitted. The client picker supports directory search and pagination. Successful creation follows the receipt's immutable `reference`, including through Quick create. Unknown outcomes lock the draft and reuse the exact request and UUID; validation failures preserve the draft. Closing a changed form uses the shared discard guard.

`/app/projects/:reference` shows the sanitized brief, protected Client/Contact references, requested delivery date, saved team assignments and paginated activity using the backend's array response. Missing optional references remain explicit; a missing member label falls back to the saved actor ID. Linked lead previews offer navigation to this Project detail page. Projects View gates sidebar/search, overview destinations and direct routes independently from organization ownership; billing restrictions preserve authorized reads. Project editing, product lines, estimates and commercial documents are outside this frontend slice. These screens depend on the qualified Inquiry transaction runtime; a missing backend route is an error rather than an empty directory.

Project verification: production build, ESLint for changed source/test files, six permission unit tests and all 21 Project browser checks passed. Browser coverage includes exact minimum/optional payloads, UUID/bearer authentication, uncertain-request recovery, filter/cursor resets, permission denial, billing restrictions, workspace isolation, details/activity and 320/375/834/1440-pixel layouts in both themes. The broader Project/Lead/Quick-create run passed 82 of 83 checks; the existing Product modal dynamic-loader exceeded its five-second visibility wait, then passed the focused diagnostic run without code changes. These are mocked browser contracts, not live API, database or deployment qualification.

Leads: `/app/leads` and `/app/leads/:leadId` implement staff inquiries against the
backend checkout `87186e0`, its `docs/inquiry-staff-api.md`, HTTP contract and service. List requests
use company-prefix search, stage/owner filters, and JSON `before` cursors; each
filter change resets pagination. Reads require `inquiries.view`, capture uses
`inquiries.add`, and assignment/corrections/stage saves use `inquiries.edit`.
The frontend accepts `.add` and the explicit staging `.create` mapping above.
Ownership alone never grants this action. The list hides Add lead when
Add permission is missing and disables it when workspace writes are paused.
One PATCH combines changed capture fields, owner, explicit client/contact selection,
transition and `expectedRevision`. Accepted values prefer corrections; original
submissions remain available. Requirements use the existing HTML editor/safe renderer
with the backend's 2,000-character limit including markup. Optional captured phone/date
cannot be cleared by this contract. Qualified leads lock capture edits and require an
explicit return with reason before client replacement. Close requires a reason;
Closed and Converted are terminal. Conversion requires `projects.add` and authorized
client/contact access, takes a separate command, and follows the returned immutable
Project reference in a protected preview. Existing converted leads resolve their
linked reference through client-filtered Project pages with explicit older-page loading.

Client/contact pickers use the authorized active directories and support creation
within the lead workflow. Created IDs remain selected after a failed lead save.
Conflict review preserves explicit edits, refreshes untouched values, and requires
acknowledging the latest revision. If qualification races with corrections, the editor
can return the lead first, then continue the preserved capture edits at the new revision.
Uncertain writes lock edits and reuse the same UUID/body. Activity inherits Inquiry
View, consumes the backend's array response, and pages with `beforeRevision`.
Assignment choices use only `purpose`/`limit` (and Project `clientId`), without the
unrelated directory search/cursor parameters. These screens use the current module
View/Add/Edit grants, without adding separate history or assignment grants.

Notification/email links at `/organizations/:organizationId/inquiries/:leadId`
keep their destination through sign-in and resolve the exact linked workspace, including explicit loading of
later workspace pages. They never fall back to another organization. Private intake
settings are Org Owner only: mask/copy the authorized URL, change the form owner,
disable an existing form, and explicitly confirm regeneration. Current URLs are
cleared during post-mutation refresh. Public forms and Enable/Publish controls remain
unavailable under the backend's rollout contract. Inquiry runtime must be enabled
and qualified; unavailable routes show errors. Browser checks mock the API and do
not establish deployed API, database, SMTP, or anonymous-intake availability.

The Add lead dialog uses a wider desktop layout: company/contact and requirement
in the main column, with delivery date, ownership and optional client/contact
selection in a secondary column. Only the form body scrolls; the header and
Clear/Cancel/Add actions remain visible. Tablet and phone layouts stack the
sections. The requirement editor exposes common tools first and keeps advanced
formatting under More formatting. Compact client selectors retain full-directory
search and pagination without always showing a second search field.

Lead verification: production build, ESLint for every changed source/test file,
and 71 browser checks across `lead-workflow`, `leads`, `quick-create`, `snackbar`,
and shared rich-text client-note regressions passed. This includes ten Add lead
layout checks across five viewport sizes in both themes. The earlier broad
391-check run returned 364 passed and 27 failed;
the stale lead Add-grant snackbar fixtures were subsequently corrected and pass
the focused rerun. The product-modal loading timeout also passes in the focused
rerun. Other broad failures include outdated selectors, retry overlays, and
unrelated product, team, setup, role, reference-list and workspace checks.
Full-project lint still reports four existing errors in `useDebouncedCallback`
and `CustomProductEditPage`. Detailed broad failures remain in `test-results`;
focused lead screenshots are in `test-results/lead-final`.

| Route                                      | Integrated behavior                                                                                                                                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/login`, `/register`, `/auth/callback`    | Supabase PKCE authentication, email confirmation, six-field applications, review status, rejected corrections, current terms                                                   |
| `/setup`, `/onboarding`, `/billing/return` | Exact server offer, recurring consent, Checkout/recovery, company progress/completion, activation status                                                                       |
| `/app`                                     | Organization discovery, workspace selection, effective permissions, billing access, overview                                                                                   |
| `/app/projects`, `/app/projects/:reference` | Project listing/search/filters, direct creation with optional assignments, details and activity                                                                                |
| `/app/clients`                             | Name-only creation, case-sensitive name-prefix search, cursor pagination                                                                                                       |
| `/app/clients/:id`                         | Rename, nested contacts, address books, defaults and independent copies                                                                                                        |
| `/app/team`                                | Owner invitation/member lists, invite, resend, cancellation, role changes and revocation                                                                                       |
| `/team/accept`                             | Fragment removal, in-memory token during sign-in, acceptance without another subscription                                                                                      |
| `/app/roles`                               | Owner role editor using catalog-supported grants/scopes, archive and assignment                                                                                                |
| `/app/billing`                             | Owner billing status, reconciliation and recovery                                                                                                                              |
| `/app/integrations`, `/app/integrations/sage` | Owner SAGE account configuration, explicit connection test, replacement and disconnect |
| `/app/products/sage` | Permission-gated SAGE catalog search, cursor paging, profile preview and draft import |
| `/admin`                                   | Platform authorization, authenticator enrollment/challenge, application review, draft offers, plan versions/history, permission catalog, billing status and extension previews |

The HTTP client appends paths to `VITE_API_BASE_URL`, which must include `/api/v1`. The local `.env` and staging QA override now point to `https://bookmysku-staging-647834327133.asia-south1.run.app/api/v1`. To use a local backend, set `/api/v1` and Vite's `API_PROXY_TARGET` (default `http://127.0.0.1:3000`). `VITE_STRIPE_PUBLISHABLE_KEY` holds the supplied Stripe test publishable key; billing currently redirects to backend-created hosted Checkout and needs no browser secret key. Restart Vite or rebuild after environment changes. Supabase URL/publishable key must match the backend identity provider. Set Stripe return URLs to `/billing/return` (or `/setup`) and email invitation links to `/team/accept` on the correct frontend origin. Serve `index.html` for application routes when hosting a static build.

## Shared behavior

- `src/styles/theme.css` owns semantic colors, typography, spacing, shadows, and both palettes. Theme preference persists, defaults to the system setting, and works when browser storage is unavailable. Authentication and workspace surfaces and loading placeholders use solid colors. Theme and icon buttons use the palette's readable foreground; table actions remain visible before hover in both themes. Shared text/password fields isolate their stacking and paint leading icons, prefixes and password controls above the input's backdrop-filter layer. Decorative icons pass clicks through to the input.
- Workspace records and permissions stay in memory, scoped to the authenticated account and selected organization. Organization switches remount workspace pages. Logout/account changes discard operation intents. Denied requests refresh permissions/access; there is no legacy-role fallback. Business writes also require server `writesAllowed`.
- Owner access checks reconcile stale billing before publishing the final access result. Background verification keeps existing buttons and drafts mounted; confirmed restrictions or failed verification remove write access. Concurrent checks share one billing refresh, with a one-minute cooldown per organization. Initial checks and organization switches wait for the new organization's own permissions and access.
- Mutation UUIDs are retained with the exact request after uncertain responses. Dialogs lock uncertain drafts for retry; completed operations discard their key. Reload and review conflicts before changing revisions. A full browser restart discards ordinary in-memory drafts; reload current records before a new edit. Checkout has server recovery across restarts and does not need the original browser key to recover an existing session.
- Payment links are restricted to HTTPS Stripe Checkout or supported hosted invoice URLs. URL success flags never establish payment/activation. Offer conflicts reload terms and clear consent. Money displays use server minor-unit amounts; the frontend does not compute eligibility, discounts, proration, tax, or invoice totals.
- Errors show safe messages and support request IDs. Forms, tokens, fragments, and payment links are not logged. Invitation tokens and private payment URLs never enter durable browser storage. Supabase manages its own sign-in persistence.
- Platform access comes from `/admin/me`, separately from workspace ownership. `ADMIN_MFA_REQUIRED` opens an authenticator challenge, including expiry during an action. The server determines freshness.

## Scope and verification

The frontend integrates Project draft listing/creation/details/activity, supplier directories, product configuration/activation, private catalog images, saved manual pricing and the SAGE flows described below. Stock, Project product lines and editing, orders, invoice creation, exports, hard client deletion and decoration execution remain outside this integration. Customer database selection remains deferred. Password recovery uses Supabase email recovery and `/reset-password`.

Validation uses lint, a production build, and Playwright with test-only Supabase values and mocked API contracts. Browser tests use port 5174 so an existing dev server on 5173 stays available. They cover auth, exact writes, safe retries, workspace switching, permission removal, billing restrictions, cursors, contact conflicts, shared addresses, offer consent, payment recovery, unsafe redirects, setup revisions, invitation handling, and both themes on mobile/desktop.

Mocked browser checks do not validate live sign-in, tenant authorization, email delivery, private GCS delivery, database transactions, or Stripe compatibility. Complete the backend handoff's real-provider acceptance flow in staging before release. No backend migration, customer-data change, deployment, merge, or push is included.

For Windows runs where automatic dev-server teardown stalls, an explicitly started test-only server on port 5174 can be reused with `PLAYWRIGHT_REUSE_TEST_SERVER=true`. Start it with the test Supabase URL/key and `/api/v1` from `playwright.config.js`, then stop it after testing. Reuse is off by default; never point mocked browser tests at an ordinary signed-in dev session. This is a test orchestration option, not a deployment setting.

Validation passed lint, production build, a full 112-check mocked browser run and an additional completion-recovery regression. The auth input icon fix also passed 37 focused browser checks, including actual paint order, contrast, spacing and click behavior in light/dark themes on mobile/desktop login, signup and company forms. Coverage includes automatic Checkout after Finish, partial autosave staying on the form, changed-offer consent review, uncertain Checkout key/body reuse, existing-session recovery, unsafe redirects, explicit subscription Start, and persistent dark-mode icons. The request-contract check verifies a fresh setup GET revision, bearer JSON PATCH and `withCredentials: false`. Authorization/isolation, catalog operations, finite polling and two-tab ownership also remain covered. A rollout-enabled browser check covers active assisted company editing with journey GET, setup GET and explicit PATCH, without ordinary application/billing or assisted-list reads. Browser runs use `--trace=off` when temporary trace cleanup stalls in this Windows/OneDrive checkout; assertions are unchanged. Default trace retention remains available for diagnosis. These checks do not qualify real Supabase, SMTP, Stripe or a deployed schema.

## SAGE frontend integration

The frontend supports the deployed `sage.catalog.view`, `sage.catalog.import`
and `sage.catalog.refresh` grants with their `all` scope, as well as the current
`sage.view`, `sage.add` and `sage.edit` contract. It maps only explicit effective
grants for access checks. Role and platform catalogs display both naming versions
under **SAGE** with View/Add/Edit actions, and retain the exact server keys and
supported scopes for saves. Product grants and owner-only cost checks still apply;
Product access never implies SAGE access. This compatibility does not change backend
roles, catalog entries or schemas.

Workspace owners connect their own account at **Workspace → Integrations → SAGE**.
The form accepts Account ID, optional Login ID and a new authentication key;
saved credentials are never returned to the browser. Save, Test connection and
Disconnect are separate explicit commands. Connection testing is not a claim of
full catalog entitlement. Unknown provider settings routes are denied.

Connected accounts show a compact summary with a masked account number, last
connection check and a clear next action. The credential form opens only through
**Change account**. Cancel clears entered secrets and retains the current account;
successful replacement returns to the summary and resets the connection-check
prompt. Disconnect is separated from the main catalog action and requires explicit
confirmation. Desktop and mobile layouts use the existing light/dark themes.

**Products → Browse SAGE** uses the existing `/sage` API. Search and bounded
cursor paging run only on explicit actions, retaining the submitted query while
filters are edited. SAGE View plus Products View permits catalog profiles;
confidential commercial panels remain owner/cost-gated. Import additionally needs
SAGE Add, Products Add and cost authority. The import preview selects a current
Product-owned supplier, optional local category and up to three source images,
then creates a draft. Images have separate status and bounded explicit recovery.
No public provider image URLs or browser-direct SAGE calls are used.

The Product **SAGE** tab offers explicit source previews, provider configuration,
exact SKU tuple selection, per-variant supplier codes, confirmed shared packaging,
ready-image association and a separately loaded pricing preview. Manual editing
continues in Variants, Images and Pricing. Pricing mapping preserves decimal strings,
null versus zero, selected tiers, padded exclusions, quantity/net basis, applicability
references, premiums and selling-price choices. Only a successful reviewed mapping
can create a new pricing draft; the existing draft editor opens for review.
Publishing and product activation remain explicit existing actions.

Source updates compare previously accepted, current local and incoming values.
Only selected safe/unchanged fields can apply; conflicts and local overrides remain
protected. The current Product DTO exposes no SAGE source metadata or operation
directory. Import links therefore carry only public source/operation IDs into the
SAGE tab. For older imports, the owner enters the known SAGE product ID to request
an update preview; the backend verifies its actual source binding. SAGE controls
are offered to eligible Product readers without inferring which products are linked.

Writes hold their exact body and UUID in component memory while uncertain, lock
competing actions, and allow an explicit same-request retry. Provider reads never
automatically repeat. Secrets and preview tokens are never stored in browser
storage or URLs. Account, workspace and effective-permission changes discard the
old component state. Backend readiness, enabled rollout, schemas, entitlement,
retention and live provider/private-storage acceptance remain operational gates.
This frontend work does not enable SAGE or make live provider requests.

Validation: all 22 mocked SAGE browser checks and 11 permission unit checks pass;
the production build and changed-file ESLint checks pass. The broader 72-check
catalog/permissions/pricing/sidebar run passed 68 checks. Four older catalog checks
remain failing on native-select assumptions or error popovers intercepting clicks
(variant correction conflict, private-image targeting and two decoration-matrix
cases). Repository-wide lint also reports unrelated existing errors in the local
intake preview, useDebouncedCallback and CustomProductEditPage. These checks use
synthetic account/provider data; real SAGE and private-storage qualification is not
claimed.

## Backend main update at `e70966f`

The frontend now includes the backend features added after `4ec7a4f`:

- `/app/suppliers` and `/app/suppliers/:supplierId` use the organization-scoped supplier directory, child contacts and addresses, and explicit defaults. Navigation/actions follow `suppliers.view`, `suppliers.add`, `suppliers.edit`, and `suppliers.delete`, including child creation and archive/restore. Purchasing remains deferred.
- `/app/master-data` originally read and edited three categories; the current backend adds decoration locations. `/admin` adds platform template draft editing and explicit publication; a valid published bundle is still required before new workspace activation.
- `/continue` reads `/onboarding/journey` and routes from its `nextAction`. Login and email confirmation use this route. Pending invitations are kept out of the owner application path.
- Version-2 billing accounts use explicit workspace preparation and the separate `billing/start` consent action. Version-1 remains on the existing activation flow.
- `/assisted/accept` captures and removes the invitation fragment before sign-in, supports account-only signup, verifies terms/email in the backend, and submits the acceptance token only in the authenticated request. `/assisted` displays owner agreement and seat-request flows using the server's billing preview.
- `/admin` adds separate email-verification intake and assisted-onboarding tabs. Assisted onboarding is opt-in and requires `VITE_ASSISTED_ONBOARDING_ENABLED=true` in a frontend deployment whose backend has the matching rollout enabled. Its API rollout defaults off.
- Registration uses the combined Supabase signup/application form by default; `VITE_REGISTRATION_HOOK_ENABLED=false` retains the legacy flow for an environment whose signed hook is not ready. Configure `VITE_REGISTRATION_TERMS_VERSION` to the current backend value and `VITE_REGISTRATION_TERMS_URL` to the published terms page. The local frontend uses the backend checkout's `v1` terms. Production rollout still requires the signed registration hook, reconciliation worker, SMTP and provider settings to be qualified. Passwords go only to Supabase; company fields use `bookmysku_application`. Confirmation returns through the existing journey to authenticated registration resume/status, including pending reconciliation and support/terms recovery. A normal saved application displays status without another form; existing accounts without an intake and explicit corrections retain the protected application form. Pending reconciliation cannot resume more often than once a minute; confirmation resend has a 60-second cooldown.

Stripe subscription Checkout (#159) was cross-checked against backend `fa61342`. Flow 4 completes company details before automatic preparation, then presents the server offer, first installment per seat, quantity and trial estimate. The estimate is relative to actual Checkout completion. **Pay and subscribe** or **Start trial** requires fresh recurring consent and sends the exact revision/terms with a retained UUID across uncertain replies. Changed offers reset consent. Flow 4 never sends manual Prepare, Start or Activate commands; legacy and assisted flows retain their respective behavior. `/billing/return` preserves its query and reconciles billing once before re-reading journey; `refresh_billing` also performs a bounded explicit refresh. Return flags grant no access. Recovery opens only the verified original Stripe URL. Production admission remains controlled by the backend flag and its API/worker/provider qualification, which this frontend change does not enable.

The registration/Stripe update passed the production build and ESLint for all changed source/test files. Focused mocked browser checks cover auth layouts, ordinary and invitation signup, cross-device confirmation, resume recovery/cooldowns, company revision conflicts, legacy billing, subscription Checkout consent/retries, first-charge estimates, provider refresh and activation routing. Full-project ESLint still reports eight pre-existing errors in unrelated form, debounce and client/product editor files.

The current UI build is code-level validation only. Live Supabase, email delivery, Stripe test clocks, backend schema release, and rollout configuration remain staging requirements; no live provider or deployment is claimed.

Super Admin uses consistent section spacing and responsive filters across its seven areas. The overview is compact; approved application profiles and billing sit side by side on desktop. Permission names and keys support local search. Review, commercial, plan and template histories expand on demand. Assisted offers group recipient, agreement and verification fields. Admin dialogs retain visible headers and pinned actions while their contents scroll; publication viewers use a table. These presentation changes preserve existing authorization, revisions, consent and mutation payloads. Mobile/desktop checks cover both themes, navigation, MFA, loading, publication/retry and billing-extension preview flows. Master-data dialog checks use the current custom select and in-app discard confirmation.
