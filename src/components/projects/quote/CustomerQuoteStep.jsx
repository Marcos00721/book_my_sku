import { useEffect, useState } from "react";
import { AlertTriangle, Eye, FileCheck2, Info, Mail, Save } from "lucide-react";
import { useWorkspace } from "../../../hooks/WorkspaceContext";
import { useMutation } from "../../../hooks/useMutation";
import { useResource } from "../../../hooks/useResource";
import {
  clientAddressesPath,
  clientContactsPath,
  clientPath,
  issuedQuotesPath,
  issueQuoteRequest,
  previewQuoteDraft,
  reviewQuoteForIssue,
  saveQuotePreparationRequest,
} from "../../../api/projects";
import { TextLink } from "../../common/TextLink";
import {
  Action,
  Dialog,
  ErrorNotice,
  Field,
  ListSkeleton,
} from "../../workspace/Elements";
import { useUnsavedChanges } from "../journey/journeyGuard";
import { quoteIsOutdated } from "../journey/journeySteps";
import { draftDecoration, isBlankDraft } from "./quoteHelpers";
import { HistoryPanel } from "./HistoryPanel";
import { ApprovalLink } from "./ApprovalLink";
import { QuoteCard } from "./QuoteCard";
import { QuoteDocument } from "./QuoteDocument";
import { formatMoney, sumMoney } from "./money";
import {
  buildPreparation,
  chargeChoices,
  checkFormFields,
  companyDetailsChanged,
  formFromPreparation,
  issuerVersions,
  normalizeAmount,
  quoteBlockerMessages,
  withClientDefaults,
} from "./quoteForm";
import { termsDueText } from "../../clients/clientText";

const DEFAULT_VALID_DAYS = 30;

/**
 * Client details, tax, delivery and terms; then preview and finalize ("issue") the quote.
 * After that the quote can be downloaded as a PDF or emailed to the client.
 * `approval`: the client's answer (see QuoteCard).
 */
export function CustomerQuoteStep({
  reference,
  project,
  lines,
  goods,
  decoration,
  draft,
  draftReady,
  quoteData,
  canEdit,
  approval,
  saved,
  refreshQuote,
  goToProducts,
  goToEmail,
  revising = false,
}) {
  const workspace = useWorkspace();
  const quote = quoteData.quote;
  const issued = quoteData.issued;
  // After finalizing, the form is hidden until the user chooses to make a new version.
  // It opens by itself when the products changed after the quote was made.
  const outdated = quoteIsOutdated(quoteData, draft);
  const [showForm, setShowForm] = useState(!issued || outdated);

  return (
    <section className="quote-step" aria-label="Customer quote">
      {issued && (
        <QuoteCard
          reference={reference}
          quote={quote}
          issued={issued}
          canEdit={canEdit}
          approval={approval}
          changed={saved}
          change={canEdit && !showForm ? () => setShowForm(true) : null}
          send={
            goToEmail &&
            workspace.can("mail.view") && (
              <Action variant="secondary" onClick={goToEmail}>
                <Mail size={16} aria-hidden="true" />
                Email to client
              </Action>
            )
          }
        >
          {quote.status === "active" && canEdit && !showForm && (
            <ApprovalLink reference={reference} issued={issued} />
          )}
        </QuoteCard>
      )}
      {issued && outdated && draftReady && showForm && (
        <div className="quote-callout is-warning">
          <AlertTriangle size={16} aria-hidden="true" />
          <p>
            You changed the products after this quote was made. Check the
            details below, then finalize the new version and send it to your
            client.
          </p>
        </div>
      )}
      {!draftReady && (showForm || !issued) && (
        <div className="quote-callout is-warning">
          <AlertTriangle size={16} aria-hidden="true" />
          <p>
            Your products or prices changed. Go to Products and click “See the
            quote” to update the total.
          </p>
          <Action variant="text-button" onClick={goToProducts}>
            Go to products
          </Action>
        </div>
      )}

      {showForm && draftReady && (
        <QuoteFormLoader
          reference={reference}
          project={project}
          lines={lines}
          goods={goods}
          decoration={decoration}
          draft={draft}
          quoteData={quoteData}
          canEdit={canEdit}
          saved={saved}
          refreshQuote={refreshQuote}
          revising={revising}
          cancel={issued ? () => setShowForm(false) : null}
        />
      )}

      {quote?.quoteNumber && (
        <HistoryPanel
          path={issuedQuotesPath(workspace.base, reference)}
          title="Earlier versions"
          describe={(item) =>
            `${item.quoteNumber} · version ${item.issuedRevision}`
          }
        />
      )}
    </section>
  );
}

// Load the client's addresses and contacts first, so the form can start with sensible choices.
function QuoteFormLoader(props) {
  const workspace = useWorkspace();
  const { project } = props;
  const client = useResource(clientPath(workspace.base, project.clientId));
  const billing = useResource(
    clientAddressesPath(workspace.base, project.clientId, "billing"),
  );
  const shipping = useResource(
    clientAddressesPath(workspace.base, project.clientId, "shipping"),
  );
  const canSeeContacts = workspace.can("contacts.view");
  const contacts = useResource(
    canSeeContacts
      ? clientContactsPath(workspace.base, project.clientId)
      : null,
  );

  if (client.loading || billing.loading || shipping.loading || contacts.loading)
    return <ListSkeleton variant="list" label="Loading client details…" />;
  return (
    <QuoteForm
      {...props}
      client={client}
      billing={billing}
      shipping={shipping}
      contacts={contacts}
      canSeeContacts={canSeeContacts}
    />
  );
}

function QuoteForm({
  reference,
  project,
  lines,
  goods,
  decoration,
  draft,
  quoteData,
  canEdit,
  saved,
  refreshQuote,
  cancel,
  client,
  billing,
  shipping,
  contacts,
  canSeeContacts,
  revising = false,
}) {
  const workspace = useWorkspace();
  const quote = quoteData.quote;
  const issuer = issuerVersions(quoteData);
  const saveMutation = useMutation();
  const issueMutation = useMutation();
  const billingOptions = billing.data?.items || [];
  const shippingOptions = shipping.data?.items || [];
  const contactItems = contacts.data?.items || [];
  const [initial] = useState(() =>
    startingForm(quote?.preparation, {
      billingOptions,
      shippingOptions,
      contactItems,
      project,
      client: client.data,
    }),
  );
  const [form, setForm] = useState(initial);
  // While the terms text is still the client's terms, the quote keeps their number of days.
  const termsFromClient =
    Boolean(form.paymentTerms) &&
    form.customerTerms.trim() === form.paymentTerms.label.trim();
  const [errors, setErrors] = useState({});
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState(null);
  const [review, setReview] = useState(null); // issue review result: { document, reviewDigest, quoteRevision }
  // Every save gives the quote a new revision, and the next save must name it.
  const [savedRevision, setSavedRevision] = useState(0);
  const quoteRevision = Math.max(savedRevision, quote?.quoteRevision ?? 0);
  const allAddresses = [...billingOptions, ...shippingOptions];
  const locked =
    !canEdit || saveMutation.pending || reviewing || issueMutation.pending;
  useUnsavedChanges(
    canEdit &&
      JSON.stringify(form) !== JSON.stringify(initial) &&
      !issueMutation.pending,
  );

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  }

  // Save the form. Returns the new quote revision, or null if it failed.
  async function saveForm({ forIssue }) {
    const problems = checkFormFields(form, { forIssue, revising });
    if (Object.keys(problems).length) {
      setErrors(problems);
      return null;
    }
    const preparation = buildPreparation(form, {
      project,
      setRevision: lines.setRevision,
      draft,
      client: client.data,
      issuer,
      addresses: allAddresses,
      contacts: contactItems,
    });
    const result = await saveMutation.run(
      ...saveQuotePreparationRequest(
        workspace.base,
        reference,
        quoteRevision,
        preparation,
      ),
    );
    if (!result) return null;
    setSavedRevision(result.data.quoteRevision);
    return result.data.quoteRevision;
  }

  async function saveAsDraft() {
    const revision = await saveForm({ forIssue: false });
    if (revision !== null)
      saved("Quote saved as a draft. Nothing has been sent to your client.");
  }

  // Save, then ask the server for the exact document the client would get.
  async function preview() {
    setReviewError(null);
    issueMutation.reset();
    const revision = await saveForm({ forIssue: true });
    if (revision === null) return;
    setReviewing(true);
    // Also read the quote again: if the company details changed, the next preview uses the new ones.
    const [checked] = await Promise.allSettled([
      reviewQuoteForIssue(workspace.base, reference, revision),
      refreshQuote(),
    ]);
    if (checked.status === "fulfilled") setReview(checked.value);
    else setReviewError(checked.reason);
    setReviewing(false);
  }

  // After a failed finalize, read the quote again so the next preview starts from the latest version.
  function closeReview() {
    setReview(null);
    if (issueMutation.error) refreshQuote().catch(() => {});
  }

  async function finalize() {
    const result = await issueMutation.run(
      ...issueQuoteRequest(
        workspace.base,
        reference,
        review.quoteRevision,
        review.reviewDigest,
      ),
    );
    if (result) {
      setReview(null);
      saved(
        `Quote ${result.data.quoteNumber} is final. Download the PDF or email it to your client.`,
      );
    }
  }

  const missing = quoteBlockerMessages(reviewError?.fields);
  const hasErrors = Object.values(errors).some(Boolean);

  return (
    <form
      className="quote-prepare"
      onSubmit={(event) => {
        event.preventDefault();
        preview();
      }}
      noValidate
    >
      <div className="quote-prepare-main">
        <ErrorNotice error={client.error} retry={client.reload} />
        <ErrorNotice error={billing.error} retry={billing.reload} />
        {!issuer && (
          <div className="quote-callout is-warning">
            <AlertTriangle size={16} aria-hidden="true" />
            <p>
              Your company setup isn’t finished, so quotes can’t be finalized
              yet. Finish company setup first.
            </p>
          </div>
        )}

        {revising && (
          <Field
            className="quote-change-reason"
            label="Why are you changing the quote?"
            value={form.changeReason}
            required
            maxLength={500}
            disabled={locked}
            placeholder="e.g. Client asked for 50 more shirts"
            hint="Saved with the new version, so everyone can see what changed."
            error={errors.changeReason}
            onChange={(event) => update("changeReason", event.target.value)}
          />
        )}

        <fieldset className="quote-section">
          <legend>
            <span className="quote-section-number" aria-hidden="true">
              1
            </span>
            Client details
          </legend>
          {!billingOptions.length && (
            <div className="quote-callout is-warning">
              <AlertTriangle size={16} aria-hidden="true" />
              <p>
                This client has no billing address yet.{" "}
                <TextLink to={`/app/clients/${project.clientId}?tab=addresses&add=billing`}>
                  Add a billing address
                </TextLink>
                , then come back.
              </p>
            </div>
          )}
          <div className="quote-form-grid">
            <Field
              label="Billing address"
              value={form.billingAddressId}
              required
              disabled={locked}
              error={errors.billingAddressId}
              onChange={(event) =>
                update("billingAddressId", event.target.value)
              }
            >
              <option value="">Choose a billing address</option>
              {billingOptions.map((address) => (
                <option
                  key={address.id}
                  value={address.id}
                  disabled={!address.readiness?.complete}
                >
                  {addressLabel(address)}
                  {address.readiness?.complete ? "" : " (incomplete)"}
                </option>
              ))}
            </Field>
            <Field
              label="Shipping address"
              value={form.shippingAddressId}
              disabled={locked}
              hint="Optional"
              onChange={(event) =>
                update("shippingAddressId", event.target.value)
              }
            >
              <option value="">No shipping address</option>
              {shippingOptions.map((address) => (
                <option
                  key={address.id}
                  value={address.id}
                  disabled={!address.readiness?.complete}
                >
                  {addressLabel(address)}
                  {address.readiness?.complete ? "" : " (incomplete)"}
                </option>
              ))}
            </Field>
            {canSeeContacts && (
              <Field
                label="Contact"
                value={form.contactId}
                disabled={locked}
                hint="Optional · Shown on the quote."
                onChange={(event) => update("contactId", event.target.value)}
              >
                <option value="">No contact</option>
                {contactItems.map((contact) => (
                  <option key={contact._id} value={contact._id}>
                    {contact.name}
                  </option>
                ))}
              </Field>
            )}
          </div>
        </fieldset>

        <fieldset className="quote-section">
          <legend>
            <span className="quote-section-number" aria-hidden="true">
              2
            </span>
            Tax and delivery
          </legend>
          <ChargeFields
            label="Tax"
            prefix="tax"
            form={form}
            errors={errors}
            update={update}
            disabled={locked}
            hint={
              client.data?.taxExempt
                ? "This client is tax exempt."
                : undefined
            }
          />
          <ChargeFields
            label="Freight"
            prefix="freight"
            form={form}
            errors={errors}
            update={update}
            disabled={locked}
            hint="Delivery or shipping charges."
          />
        </fieldset>

        <fieldset className="quote-section">
          <legend>
            <span className="quote-section-number" aria-hidden="true">
              3
            </span>
            Terms
          </legend>
          <div className="quote-form-grid">
            <Field
              label="Valid until"
              type="date"
              value={form.validUntil}
              required
              disabled={locked}
              error={errors.validUntil}
              min={new Date().toISOString().slice(0, 10)}
              hint="The quote expires at the end of this day."
              onChange={(event) => update("validUntil", event.target.value)}
            />
            <label className="quote-textarea is-wide">
              <span>
                Payment and delivery terms{" "}
                <small className="muted">Optional</small>
              </span>
              <textarea
                rows={3}
                value={form.customerTerms}
                disabled={locked}
                aria-invalid={Boolean(errors.customerTerms) || undefined}
                placeholder="e.g. 50% deposit on order, balance on delivery. Delivery 10 working days after artwork approval."
                onChange={(event) =>
                  update("customerTerms", event.target.value)
                }
              />
              {errors.customerTerms && (
                <small className="field-error" role="alert">
                  {errors.customerTerms}
                </small>
              )}
              {!errors.customerTerms && termsFromClient && (
                <small className="muted quote-terms-source">
                  The client’s payment terms.{" "}
                  {termsDueText(form.paymentTerms.days)}
                </small>
              )}
              {!errors.customerTerms &&
                !termsFromClient &&
                form.paymentTerms &&
                form.customerTerms.trim() && (
                  <small className="muted quote-terms-source">
                    Changed from the client’s terms, so invoices won’t set
                    their due date by themselves.
                  </small>
                )}
            </label>
          </div>
        </fieldset>

        <label
          className={
            errors.productionChargesComplete
              ? "quote-check quote-confirm has-error"
              : "quote-check quote-confirm"
          }
        >
          <input
            type="checkbox"
            checked={form.productionChargesComplete}
            disabled={locked}
            onChange={(event) =>
              update("productionChargesComplete", event.target.checked)
            }
          />
          <span>
            I confirm all production charges (products, printing and embroidery,
            setup) are included in this quote.
            {errors.productionChargesComplete && (
              <small className="field-error" role="alert">
                {errors.productionChargesComplete}
              </small>
            )}
          </span>
        </label>

        {hasErrors && (
          <p className="field-error quote-form-summary" role="alert">
            Please fix the highlighted fields.
          </p>
        )}
        {missing.length > 0 && (
          <div className="quote-callout is-warning" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <div>
              <p>Before finalizing, please:</p>
              <ul>
                {missing.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {companyDetailsChanged(reviewError) && (
          <div className="quote-callout is-warning" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <p>
              Your company details changed. Click “Preview quote” again to use
              the latest ones.
            </p>
          </div>
        )}
        {reviewError &&
          !missing.length &&
          !companyDetailsChanged(reviewError) && (
            <ErrorNotice error={reviewError} />
          )}
        <ErrorNotice error={saveMutation.error} />

        {canEdit && (
          <div className="quote-step-actions quote-prepare-actions">
            {cancel && (
              <Action variant="secondary" onClick={cancel} disabled={locked}>
                Cancel
              </Action>
            )}
            <Action variant="secondary" onClick={saveAsDraft} disabled={locked}>
              <Save size={16} aria-hidden="true" />
              {saveMutation.pending && !reviewing ? "Saving…" : "Save as draft"}
            </Action>
            <Action type="submit" disabled={locked || !issuer}>
              <Eye size={16} aria-hidden="true" />
              {reviewing ? "Preparing preview…" : "Preview quote"}
            </Action>
          </div>
        )}
        {!canEdit && (
          <div className="quote-callout">
            <Info size={16} aria-hidden="true" />
            <p>You can view this quote but not change it.</p>
          </div>
        )}
      </div>

      <QuoteSummary
        reference={reference}
        project={project}
        lines={lines}
        goods={goods}
        decoration={decoration}
        draft={draft}
        form={form}
      />

      {review && (
        <Dialog
          title="Preview your quote"
          size="xl"
          close={closeReview}
          locked={issueMutation.pending || issueMutation.uncertain}
          description="This is exactly what your client will receive. Finalizing gives it a quote number and locks the prices. Then you can download the PDF or email it."
        >
          <QuoteDocument document={review.document} />
          {companyDetailsChanged(issueMutation.error) ? (
            <div className="quote-callout is-warning" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <p>
                Your company details changed, so this preview is out of date.
                Click “Back to edit”, then “Preview quote” again.
              </p>
            </div>
          ) : (
            <ErrorNotice error={issueMutation.error} />
          )}
          <div className="dialog-footer">
            <Action
              variant="secondary"
              onClick={closeReview}
              disabled={issueMutation.pending}
            >
              Back to edit
            </Action>
            <Action onClick={finalize} disabled={issueMutation.pending}>
              <FileCheck2 size={16} aria-hidden="true" />
              {issueMutation.pending
                ? "Finalizing…"
                : issueMutation.uncertain
                  ? "Retry"
                  : "Finalize quote"}
            </Action>
          </div>
        </Dialog>
      )}
    </form>
  );
}

/**
 * Running total beside the form: the products + logos subtotal from the Products step
 * (worked out by the server), plus the tax and delivery typed here.
 * The preview shows the exact document.
 */
export function QuoteSummary({
  reference,
  project,
  lines,
  goods,
  decoration,
  draft,
  form,
  note = "Click “Preview quote” to see the exact document.",
}) {
  const workspace = useWorkspace();
  const [result, setResult] = useState(null);
  const treatments = draft?.revision?.treatments;
  // The same request the charging choice makes for its totals, with the saved choices.
  const bodyKey =
    treatments && goods?.latestRevisionId && (decoration?.latestRevisionId || isBlankDraft(draft))
      ? JSON.stringify({
          expectedProjectRevision: project.revision,
          expectedSetRevision: lines.setRevision,
          goods: {
            revisionId: goods.latestRevisionId,
            expectedPricingRevision: goods.pricingRevision,
          },
          decoration: draftDecoration(draft, decoration),
          treatments: treatments.map(({ componentId, treatment }) => ({
            componentId,
            treatment,
          })),
        })
      : null;

  useEffect(() => {
    if (!bodyKey) return undefined;
    let cancelled = false;
    previewQuoteDraft(workspace.base, reference, JSON.parse(bodyKey))
      .then((data) => {
        if (!cancelled) setResult(data);
      })
      .catch(() => {
        if (!cancelled) setResult({ failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [workspace.base, reference, bodyKey]);

  const subtotal = result?.selectedChargesSubtotal || null;
  const tax = chargeAmount(form.taxKind, form.taxAmount);
  const freight = chargeAmount(form.freightKind, form.freightAmount);
  const known = [subtotal, tax.amount, freight.amount].filter(Boolean);
  const total = subtotal ? sumMoney(known) : null;
  const partial = tax.kind === "unknown" || freight.kind === "unknown";

  return (
    <aside className="quote-summary-card" aria-label="Quote summary">
      <h3>Quote summary</h3>
      <dl>
        <div>
          <dt>Products + logos</dt>
          <dd>{result || !bodyKey ? formatMoney(subtotal) : "Loading…"}</dd>
        </div>
        <div>
          <dt>Tax</dt>
          <dd>{tax.text}</dd>
        </div>
        <div>
          <dt>Freight</dt>
          <dd>{freight.text}</dd>
        </div>
        <div className="is-total">
          <dt>{partial ? "Total so far" : "Estimated total"}</dt>
          <dd>{total ? formatMoney(total) : "—"}</dd>
        </div>
      </dl>
      <p className="muted">
        {partial
          ? "Tax or freight is not decided yet, so the quote will show the charges known so far."
          : note}
      </p>
      <EstimatedProfit profit={draft?.estimatedProfit} />
    </aside>
  );
}

/**
 * Owner only: the server sends this to the workspace owner and nobody else. It is an
 * estimate from saved product costs, before tax and freight, not money received.
 */
function EstimatedProfit({ profit }) {
  if (!profit) return null;
  const loss = profit.available && String(profit.amount).startsWith("-");
  return (
    <div className="quote-profit" aria-label="Estimated profit">
      <div className="quote-profit-row">
        <span>Estimated profit</span>
        <strong className={loss ? "is-loss" : undefined}>
          {profit.available ? formatMoney(profit.amount) : "Not available"}
        </strong>
      </div>
      <p className="muted">
        {profit.available
          ? `Only you see this. Products${loss ? " cost more than this quote charges" : " and logos minus their costs"}, before tax and freight.`
          : "Only you see this. Some product or logo costs aren’t saved yet, so it can’t be worked out."}
      </p>
    </div>
  );
}

function chargeAmount(kind, amount) {
  if (kind === "supplied_amount") {
    const valid = /^\d+(\.\d{1,2})?$/.test(String(amount).trim());
    return {
      kind,
      amount: valid ? normalizeAmount(amount) : null,
      text: valid ? formatMoney(normalizeAmount(amount)) : "Enter an amount",
    };
  }
  if (kind === "exempt")
    return { kind, amount: "0.00", text: "Tax exempt" };
  if (kind === "explicitly_excluded")
    return { kind, amount: null, text: "Not included" };
  return { kind: "unknown", amount: null, text: "Not decided yet" };
}

export function ChargeFields({ label, prefix, form, errors, update, disabled, hint }) {
  const kind = form[`${prefix}Kind`];
  const choices = chargeChoices.filter(
    (choice) => !choice.taxOnly || prefix === "tax",
  );
  return (
    <div className="quote-charge-row">
      <Field
        label={`${label} choice`}
        value={kind}
        disabled={disabled}
        hint={hint}
        onChange={(event) => update(`${prefix}Kind`, event.target.value)}
      >
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </Field>
      {kind === "supplied_amount" && (
        <Field
          label={`${label} amount (USD)`}
          inputMode="decimal"
          placeholder="0.00"
          value={form[`${prefix}Amount`]}
          disabled={disabled}
          error={errors[`${prefix}Amount`]}
          onChange={(event) => update(`${prefix}Amount`, event.target.value)}
        />
      )}
      {kind !== "unknown" && (
        <Field
          label={
            kind === "explicitly_excluded"
              ? `${label} note (shown to client)`
              : `${label} note (optional)`
          }
          value={form[`${prefix}Note`]}
          maxLength={300}
          disabled={disabled}
          error={errors[`${prefix}Note`]}
          placeholder={
            kind === "explicitly_excluded"
              ? `${label} billed separately`
              : kind === "exempt"
                ? "Tax exempt (e.g. resale certificate on file)"
                : ""
          }
          onChange={(event) => update(`${prefix}Note`, event.target.value)}
        />
      )}
    </div>
  );
}

// The saved form, or for a brand-new quote a form with sensible choices already made,
// including the client's payment terms and tax exemption.
function startingForm(
  preparation,
  { billingOptions, shippingOptions, contactItems, project, client },
) {
  const saved = formFromPreparation(preparation || {});
  if (preparation) return saved;
  const form = withClientDefaults(saved, client);
  const onlyComplete = (list) => {
    const complete = list.filter((address) => address.readiness?.complete);
    return complete.length === 1 ? complete[0].id : "";
  };
  const validUntil = new Date();
  validUntil.setDate(validUntil.getDate() + DEFAULT_VALID_DAYS);
  const pad = (value) => String(value).padStart(2, "0");
  return {
    ...form,
    billingAddressId: onlyComplete(billingOptions),
    shippingAddressId: onlyComplete(shippingOptions),
    contactId: contactItems.some((contact) => contact._id === project.contactId)
      ? project.contactId
      : "",
    validUntil: `${validUntil.getFullYear()}-${pad(validUntil.getMonth() + 1)}-${pad(validUntil.getDate())}`,
  };
}

function addressLabel(address) {
  const postal = address.address || {};
  return [
    address.label || address.companyName,
    postal.line1,
    postal.city,
    postal.postalCode,
  ]
    .filter(Boolean)
    .join(", ");
}
