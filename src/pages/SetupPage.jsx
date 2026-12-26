import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDraftGuard } from "../hooks/useDraftGuard";
import { useJourneyStatus } from "../hooks/useJourneyStatus";
import { useResource } from "../hooks/useResource";
import { useCheckoutRefresh } from "../hooks/useCheckoutRefresh";
import { useLocation, useSearchParams } from "react-router-dom";
import { api } from "../services/api";
import { readWithRetry } from "../services/workspace";
import { getAuthClient } from "../services/auth";
import { createOnboardingCoordinator } from "../services/onboardingCoordinator";
import { ConflictReview } from "../components/workspace/RecordTools";
import { Navigate } from "react-router-dom";
import { ArrowRight, CheckCircle2, Pencil } from "lucide-react";
import { BrandMark } from "../components/auth/BrandMark";
import { PageLoader } from "../components/common/Loader";
import { ButtonLink } from "../components/common/ButtonLink";
import { BillingPanel } from "../components/workspace/BillingPanel";
import { GeographyFields } from "../components/workspace/GeographyFields";
import { CheckoutTerms } from "../components/workspace/CheckoutTerms";
import { PaymentHandoff } from "../components/workspace/PaymentHandoff";
import { SetupCelebration } from "../components/workspace/SetupCelebration";
import { SetupStepper } from "../components/workspace/SetupStepper";
import { CatalogSyncStep } from "../components/workspace/CatalogSyncStep";
import { setupStepFromJourney } from "../utils/setupProgress";
import {
  Action,
  ErrorNotice,
  PageHeader,
  Status,
} from "../components/workspace/Elements";
import { useMutation } from "../hooks/useMutation";
import { AppFormProvider } from "../components/forms/AppFormProvider";
import { FormTextField } from "../components/forms/FormTextField";
import { FormSubmitButton } from "../components/forms/FormSubmitButton";
import { FormApiAlert } from "../components/forms/FormApiAlert";
import { useAppForm } from "../components/forms/useAppForm";
import {
  companySetupDefaults,
  companySetupFieldErrors,
  companySetupPayload,
  companySetupSchema,
  countryRules,
  postalCodeRequired,
} from "../schemas/companySetupSchema";

// Long enough to see the tick draw and the checklist fill in.
const PAYMENT_CELEBRATION_MS = 2800;

// The checklist shows the real state: payment done, then the workspace
// either ready (about to open) or still being set up.
function paymentCelebrationSteps(action, billing) {
  const workspaceReady = ["open_workspace", "choose_workspace"].includes(action);
  const needsSupport = ["contact_support", "support_required"].includes(action);
  return [
    {
      label: billing?.status === "trialing" ? "Free trial started" : "Payment received",
      state: "done",
    },
    workspaceReady
      ? { label: "Workspace ready", state: "done" }
      : needsSupport
        ? { label: "Workspace setup needs a support check", state: "pending" }
        : { label: "Setting up your workspace", state: "active" },
    { label: "Opening your workspace", state: workspaceReady ? "active" : "pending" },
  ];
}

// The one active workspace this person owns, where catalog sync can be saved.
function ownedActiveWorkspace(workspaces) {
  const owned = (workspaces?.items || []).filter(
    (item) => item.owner && item.status === "active",
  );
  return owned.length === 1 ? owned[0] : null;
}

export function SetupPage() {
  const journey = useJourneyStatus();
  if (journey.loading) return <PageLoader label="Loading your setup progress…" />;
  if (!journey.data)
    return <ErrorNotice error={journey.error} retry={journey.reload} />;
  return <SetupJourney key={journey.data.actorId} journey={journey} />;
}

function SetupJourney({ journey }) {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const [handoff, setHandoff] = useState(null);
  const [paymentError, setPaymentError] = useState(null);
  const [wizardPhase, setWizardPhase] = useState("company");
  const current = journey.data;
  const [celebrationAllowed] = useState(() =>
    location.pathname === '/billing/return' || searchParams.get("payment") === "success" ||
    !["open_workspace", "choose_workspace", "contact_owner"].includes(current.nextAction),
  );
  const [celebrationDismissed, setCelebrationDismissed] = useState(false);
  // Catalog sync is offered once, right after a payment confirmed on this page.
  const [catalogOffered, setCatalogOffered] = useState(false);
  const [catalogDone, setCatalogDone] = useState(false);
  const assistedGrant =
    import.meta.env.VITE_ASSISTED_ONBOARDING_ENABLED === "true" &&
    current.assisted?.current?.scope === "organization" &&
    current.assisted.current.state === "accepted"
      ? current.assisted.current
      : null;
  const action = current.nextAction;
  const subscriptionCheckout = current.billing?.flowVersion != null
    ? current.billing.flowVersion === 4
    : current.offer?.checkoutMode === 'subscription';
  const opensWorkspace = ["open_workspace", "choose_workspace"].includes(action);
  // Once a workspace is active, journey omits billing. Read its authoritative
  // status before celebrating a Checkout return or a live setup transition.
  const returnedBilling = useResource(
    celebrationAllowed &&
    !celebrationDismissed &&
    !assistedGrant &&
    opensWorkspace &&
    !current.billing &&
    current.application?.status === "approved"
      ? `/applications/${current.application.id}/billing`
      : null,
  );
  const paymentReturn = location.pathname === '/billing/return' || searchParams.has('payment');
  const checkoutRefresh = useCheckoutRefresh({
    snapshot: current,
    returned: paymentReturn,
    enabled: !assistedGrant && (subscriptionCheckout || returnedBilling.data?.flowVersion === 4),
    accept: journey.accept,
  });
  const confirmedBilling = checkoutRefresh.billing || current.billing || returnedBilling.data;
  const paymentConfirmed = confirmedBilling?.billingEligible === true;
  const celebratingPayment =
    celebrationAllowed && !celebrationDismissed && !assistedGrant &&
    paymentConfirmed && !journey.error && !checkoutRefresh.pending && !checkoutRefresh.error;
  const finishPaymentCelebration = useCallback(() => {
    setCelebrationDismissed(true);
    setHandoff(null);
    setWizardPhase("workspace");
    setCatalogOffered(true);
  }, []);
  const finishCatalogSync = useCallback(() => setCatalogDone(true), []);
  const catalogWorkspace = ownedActiveWorkspace(current.workspaces);
  const showCatalogSync =
    catalogOffered &&
    !catalogDone &&
    opensWorkspace &&
    !assistedGrant &&
    !celebratingPayment &&
    catalogWorkspace != null;
  if (returnedBilling.loading)
    return <PageLoader label="Checking your payment confirmation…" />;
  if (checkoutRefresh.pending)
    return <PageLoader label="Verifying your Checkout with the billing service…" />;
  if (checkoutRefresh.error)
    return <ErrorNotice error={checkoutRefresh.error} retry={checkoutRefresh.retry} />;
  if (
    ["open_workspace", "choose_workspace", "contact_owner"].includes(action) &&
    !(assistedGrant && current.setup) &&
    !celebratingPayment &&
    !showCatalogSync
  )
    return <Navigate to="/app" replace />;
  if (
    [
      "verify_email",
      "choose_onboarding",
      "resume_registration",
      "submit_application",
      "correct_application",
      "await_review",
    ].includes(action)
  )
    return <Navigate to="/register" replace />;
  if (action === "resume_invitation")
    return <Navigate to="/team/accept" replace />;
  if (action === "accept_assisted_invitation")
    return <Navigate to="/assisted/accept" replace />;
  if (action === "prepare_assisted_workspace" && !current.setup)
    return <Navigate to="/assisted" replace />;
  const collectAtFinish =
    !assistedGrant &&
    !subscriptionCheckout &&
    current.setup &&
    !current.setup.complete &&
    !current.setup.locked &&
    current.offer?.state === "available" &&
    current.offer.checkoutAllowed &&
    current.platform?.ready === true;
  const resumeCheckout =
    !assistedGrant &&
    ["checkout_creating", "checkout_pending"].includes(
      current.billing?.status,
    );
  const activeStep =
    showCatalogSync
      ? "catalog"
      : celebratingPayment
      ? "payment"
      : (paymentConfirmed || assistedGrant) && current.setup?.complete
        ? "workspace"
        : wizardPhase === "payment" || (resumeCheckout && current.setup?.complete)
          ? "payment"
          : wizardPhase === "celebrate"
            ? "company"
            : setupStepFromJourney(current);
  const completedThrough =
    activeStep === "catalog"
      ? "workspace"
      : activeStep === "workspace" && paymentConfirmed
      ? "payment"
      : current.setup?.complete || activeStep === "payment" || wizardPhase === "celebrate"
        ? "company"
        : null;
  function changed(nextJourney, paymentRequest) {
    if (paymentRequest) {
      setPaymentError(null);
      setHandoff({ ...paymentRequest, actorId: nextJourney.actorId });
    }
    if (nextJourney?.actorId === current.actorId) journey.accept(nextJourney);
    else journey.reload();
  }
  return (
    <div className="setup-layout">
      <header className="setup-top">
        <BrandMark />
        <div className="actions">
          {/* Only useful to someone who already has a workspace. */}
          {(current.workspaces?.items?.length || 0) > 0 && (
            <ButtonLink variant="secondary" to="/app">
              Workspace
            </ButtonLink>
          )}
          <Action variant="secondary" onClick={journey.reload}>
            Check current status
          </Action>
        </div>
      </header>
      <PageHeader
        eyebrow="LET’S MAKE IT YOURS"
        title="Your next chapter starts here."
        description="Complete each step in order — company details, payment, workspace, then catalog sync."
      />
      <SetupStepper current={activeStep} completedThrough={completedThrough} />
      <ErrorNotice error={journey.error} retry={journey.reload} />
      <ErrorNotice error={paymentError} />
      {journey.pollingExhausted && (
        <p className="notice">
          Automatic checks have paused after several attempts. Check the current
          status manually, or contact support if billing remains pending.
        </p>
      )}
      {["contact_support", "support_required"].includes(action) && (
        <p className="notice">
          {current.platform?.reason === "PLATFORM_NOT_READY"
            ? "Workspace setup is temporarily unavailable. Your saved company details are preserved. Contact support or check the current status again."
            : "Your workspace needs support review. Your saved company details are preserved."}
          {paymentConfirmed ? " Your confirmed payment remains in place." : ""}
        </p>
      )}
      {showCatalogSync ? (
        <div className="setup-step-panel">
          <CatalogSyncStep
            key={catalogWorkspace.id}
            organizationId={catalogWorkspace.id}
            onDone={finishCatalogSync}
          />
        </div>
      ) : null}
      {celebratingPayment ? (
        <section className="panel setup-step-panel">
          <SetupCelebration
            title={subscriptionCheckout || returnedBilling.data?.flowVersion === 4 ? 'Subscription confirmed' : 'Payment confirmed'}
            description="Thank you! Here’s what happens next."
            steps={paymentCelebrationSteps(action, confirmedBilling)}
            continueLabel="Continue to workspace"
            autoAdvanceMs={PAYMENT_CELEBRATION_MS}
            onContinue={finishPaymentCelebration}
          />
        </section>
      ) : null}
      {celebratingPayment || showCatalogSync
        ? null
        : current.setup && (
            <div className="setup-step-panel">
              <CompanySetup
                key={current.actorId}
                actorId={current.actorId}
                setup={current.setup}
                snapshot={current}
                organization={current.provisioning}
                nextAction={action}
                subscriptionCheckout={subscriptionCheckout}
                assistedGrantId={assistedGrant?.id}
                assistedEligible={assistedGrant?.access?.eligible}
                applicationId={current.application?.id}
                paymentPreview={collectAtFinish ? current.offer : null}
                resumeCheckout={resumeCheckout}
                wizardPhase={
                  resumeCheckout && !collectAtFinish ? "payment" : wizardPhase
                }
                onWizardPhaseChange={setWizardPhase}
                changed={changed}
              />
            </div>
          )}
      {celebratingPayment || showCatalogSync ? null : handoff ? (
        <div className="setup-step-panel">
          <PaymentHandoff
            request={handoff}
            snapshot={current}
            reload={journey.reload}
            done={(error) => {
              setHandoff(null);
              if (error) setPaymentError(error);
            }}
          />
        </div>
      ) : assistedGrant ? (
        <section className="panel setup-step-panel">
          <h2>Assisted billing checklist</h2>
          <p className="muted">
            Review your accepted agreement and future billing requirements
            separately.
          </p>
          <ButtonLink variant="secondary" to="/assisted">
            Review assisted billing
          </ButtonLink>
        </section>
      ) : current.application?.status === "approved" &&
        (!subscriptionCheckout || current.setup?.complete) &&
        current.billing &&
        current.offer &&
        action !== "contact_support" &&
        !collectAtFinish &&
        wizardPhase !== "celebrate" ? (
        <div className="setup-step-panel">
          <BillingPanel
            key={current.application.id}
            applicationId={current.application.id}
            snapshot={current}
            changed={changed}
          />
        </div>
      ) : null}
    </div>
  );
}

function CompanySetup({
  actorId,
  setup,
  snapshot,
  organization,
  nextAction,
  subscriptionCheckout,
  assistedGrantId,
  assistedEligible,
  applicationId,
  paymentPreview,
  resumeCheckout,
  wizardPhase,
  onWizardPhaseChange,
  changed,
}) {
  const mutation = useMutation();
  const preparation = useMutation();
  const [editing, setEditing] = useState(!setup.complete && !setup.locked);
  async function activate() {
    if (
      await mutation.run(
        "post",
        "/onboarding/activate",
        {},
        { idempotent: false },
      )
    )
      changed();
  }
  async function prepare() {
    const path = assistedGrantId
      ? "/assisted/" + assistedGrantId + "/prepare"
      : "/onboarding/setup/prepare";
    if (await preparation.run("post", path, {})) changed();
  }
  const mayPrepare =
    (!subscriptionCheckout && nextAction === "prepare_workspace") ||
    (nextAction === "prepare_assisted_workspace" &&
      assistedGrantId &&
      assistedEligible &&
      setup.complete &&
      !["prepared", "active"].includes(organization?.status) &&
      organization?.provisioning?.state !== "in_progress");
  const sectionTitle =
    wizardPhase === "payment"
      ? "Payment"
      : wizardPhase === "workspace" && !editing
        ? "Workspace"
        : "Company details";
  const completed = (setup.locked || setup.complete) && !editing;
  const compactSummary = completed && subscriptionCheckout && !organization?.failureCode;
  const canEdit = !setup.locked && nextAction !== "contact_support";
  const editDisabled = mutation.pending || mutation.uncertain || preparation.pending || preparation.uncertain;
  function editCompany() {
    onWizardPhaseChange?.("company");
    setEditing(true);
  }
  return (
    <section className={`panel${compactSummary ? ' setup-company-summary' : ''}`}>
      <div className="section-heading">
        {compactSummary ? (
          <div className="setup-company-heading">
            <span className="setup-company-icon" aria-hidden="true"><CheckCircle2 size={22} /></span>
            <div>
              <h2>{sectionTitle}</h2>
              <p className="muted">{[setup.industry, setup.address?.city, setup.address?.country].filter(Boolean).join(' · ') || 'Your company details are saved.'}</p>
            </div>
          </div>
        ) : <h2>{sectionTitle}</h2>}
        <div className="actions setup-company-actions">
          <Status value={sectionTitle === "Workspace"
            ? organization?.status || "pending"
            : setup.complete ? "complete" : "in progress"} />
          {compactSummary && canEdit && (
            <Action variant="text-button" disabled={editDisabled} onClick={editCompany}>
              <Pencil size={15} aria-hidden="true" />
              Edit company details
            </Action>
          )}
        </div>
      </div>
      {compactSummary ? (
        <ErrorNotice error={mutation.error || preparation.error} retry={changed} />
      ) : completed ? (
        <>
          <p className="muted">
            {setup.locked
              ? organization?.status === "prepared"
                ? subscriptionCheckout
                  ? "Your company details are saved and your workspace is prepared. Review the offer below to continue with your subscription."
                  : "Your company details are saved and locked. Your workspace is prepared; complete the card and billing steps below."
                : "Your company details are locked while your workspace is provisioned."
              : "Company details are complete. Follow the current workspace step before continuing."}
          </p>
          {organization && (
            <div className="notice">
              <Status value={organization.status} />
              <p>{organization.provisioning?.state?.replaceAll("_", " ")}</p>
              {organization.failureCode && <p>{organization.failureCode}</p>}
            </div>
          )}
          <ErrorNotice
            error={mutation.error || preparation.error}
            retry={changed}
          />
          <div className="actions">
            {nextAction === "wait_provisioning" ? (
              <p className="notice">
                Your workspace is being prepared. Status checks run with bounded
                backoff; you can also check the current status above.
              </p>
            ) : organization?.status === "active" ? (
              <p className="notice">
                Your workspace is active. Company details and future billing
                requirements remain separate.
              </p>
            ) : mayPrepare ? (
              <Action disabled={preparation.pending} onClick={prepare}>
                {preparation.pending
                  ? "Preparing workspace…"
                  : preparation.uncertain
                    ? "Retry preparation"
                    : "Prepare workspace"}
                <ArrowRight size={16} />
              </Action>
            ) : !subscriptionCheckout && nextAction === "activate_workspace" ? (
              <Action disabled={mutation.pending} onClick={activate}>
                {mutation.pending
                  ? "Activating workspace…"
                  : "Activate workspace"}
                <ArrowRight size={16} />
              </Action>
            ) : null}
            {canEdit && (
              <Action
                variant="secondary"
                disabled={editDisabled}
                onClick={editCompany}
              >
                Edit company details
              </Action>
            )}
          </div>
        </>
      ) : (
        <CompanyForm
          actorId={actorId}
          setup={setup}
          snapshot={snapshot}
          readOnly={setup.locked}
          applicationId={applicationId}
          paymentPreview={paymentPreview}
          resumeCheckout={resumeCheckout}
          wizardPhase={wizardPhase}
          onWizardPhaseChange={onWizardPhaseChange}
          saved={(nextJourney, paymentRequest) => {
            setEditing(false);
            changed(nextJourney, paymentRequest);
          }}
        />
      )}
    </section>
  );
}

function CompanyForm({
  actorId,
  setup,
  snapshot,
  readOnly,
  saved,
  applicationId,
  paymentPreview,
  resumeCheckout,
  wizardPhase = 'company',
  onWizardPhaseChange,
}) {
  // The server's country list says where a state and a postal code are
  // needed, so the form asks for them before anything is sent.
  const countries = useResource('/reference/countries')
  const countryList = countries.data?.countries
  const schema = useMemo(() => companySetupSchema(countryList), [countryList])
  const form = useAppForm(schema, {
    defaultValues: companySetupDefaults(setup),
  })
  const { isDirty, isSubmitting } = form.formState
  useDraftGuard(isDirty)

  const [coordinator, setCoordinator] = useState(null)
  const factory = useRef(null)
  const initialSetup = useRef(setup)
  const subjectId = useRef(null)
  const [acceptedPayment, setAcceptedPayment] = useState('')
  const [redirectingToPayment, setRedirectingToPayment] = useState(false)
  const steppedPayment = Boolean(paymentPreview) && !resumeCheckout
  const phase = steppedPayment
    ? wizardPhase
    : resumeCheckout
      ? 'payment'
      : 'company'
  const paymentBody = paymentPreview
    ? {
        expectedOfferRevision: paymentPreview.offer.revision,
        recurringConsent: true,
        termsVersion: paymentPreview.consent.termsVersion,
      }
    : null
  const paymentKey = paymentBody
    ? JSON.stringify([applicationId, paymentBody])
    : ''
  const paymentAccepted = Boolean(paymentKey && paymentKey === acceptedPayment)
  const [state, setState] = useState({
    pending: false,
    error: null,
    uncertain: false,
  })
  const mutation = state
  const completion = state
  const geographyValues = form.watch()
  const needsPostalCode = postalCodeRequired(
    countryRules(countryList, geographyValues.country),
  )

  // Put the server's field problems on the fields themselves.
  function showFieldErrors(error) {
    const problems = companySetupFieldErrors(error)
    for (const [name, message] of problems)
      form.setError(name, { type: 'server', message })
    // The fields are locked while saving; focus once they are open again.
    if (problems.length) setTimeout(() => form.setFocus(problems[0][0]), 0)
  }

  function clearApiError() {
    setState((current) =>
      current.error || current.uncertain
        ? { ...current, error: null, uncertain: false }
        : current,
    )
  }

  useEffect(() => {
    if (!state.error) return undefined
    const subscription = form.watch(() => clearApiError())
    return () => subscription.unsubscribe()
  }, [form, state.error])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    async function initialize() {
      try {
        const { data } = await getAuthClient().auth.getSession()
        const subject = data.session?.user.id
        if (!active) return
        if (!actorId || !subject)
          throw new Error(
            'Your setup identity could not be confirmed. Reload your session.',
          )
        subjectId.current = subject
        factory.current = (reviewed) => {
          let seed = reviewed
          const baseline = reviewed || initialSetup.current
          return createOnboardingCoordinator({
            allowCompletedEdits: baseline.complete && !baseline.locked,
            actorId,
            currentActorId: () => (active ? actorId : null),
            withLock: async (name, task) => {
              if (!navigator.locks)
                throw new Error(
                  'This browser cannot coordinate setup across tabs. Use a browser with Web Locks support.',
                )
              return navigator.locks.request(name, task)
            },
            request: async (method, path, body) => {
              const current = await getAuthClient().auth.getSession()
              if (!active || current.data.session?.user.id !== subject)
                throw new Error(
                  'Your account changed. Reload setup before continuing.',
                )
              if (method === 'GET' && path === '/onboarding/setup' && seed) {
                const result = seed
                seed = null
                return result
              }
              const options = { signal: controller.signal }
              // A read may be asked a second time; a write is sent once.
              return (
                await (method === 'GET'
                  ? readWithRetry(() => api.get(path, options), controller.signal)
                  : api[method.toLowerCase()](path, body, options))
              ).data
            },
            refreshPermissions: async (workspaces) => {
              for (const org of workspaces.items.filter(
                (item) => item.status === 'active',
              ))
                await Promise.all([
                  api.get(`/organizations/${org.id}/permissions`, {
                    signal: controller.signal,
                  }),
                  api.get(`/organizations/${org.id}/access`, {
                    signal: controller.signal,
                  }),
                ])
              window.dispatchEvent(new Event('workspace-access-changed'))
            },
          })
        }
        const instance = factory.current()
        const current = await instance.load()
        if (active) {
          // The fields were already open with the journey's copy. Take the
          // saved details, but keep anything typed in the meantime.
          form.reset(companySetupDefaults(current), { keepDirtyValues: true })
          setCoordinator(instance)
        }
      } catch (error) {
        if (active) setState({ pending: false, error, uncertain: false })
      }
    }
    void initialize()
    return () => {
      active = false
      controller.abort()
    }
    // Load once per actor; form.reset fills fields from the server.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actorId])

  // The fields open at once with the details the journey already brought, so
  // typing can start while the saved copy and its revision load. Saving still
  // waits for that copy.
  const fieldsReady = !readOnly
  useEffect(() => {
    if (fieldsReady && !form.getValues('industry')) form.setFocus('industry')
  }, [fieldsReady, form])

  const busy =
    isSubmitting ||
    mutation.pending ||
    mutation.uncertain ||
    completion.pending ||
    completion.uncertain ||
    redirectingToPayment
  const locked = readOnly || !coordinator || busy
  const fieldsLocked = readOnly || busy

  async function finish() {
    if (!coordinator || readOnly || redirectingToPayment) return
    const valid = await form.trigger()
    if (!valid) return
    if (paymentPreview && !paymentAccepted && !completion.uncertain) return
    setState({ pending: true, error: null, uncertain: false })
    try {
      const values = form.getValues()
      if (!state.uncertain) coordinator.edit(companySetupPayload(values))
      // The screen already shows the current journey, so Finish need not read
      // it again first. After an unclear result it reads a fresh one.
      const journey = await coordinator.finish(
        state.uncertain ? undefined : snapshot,
      )
      form.reset(values)
      const paymentRequest =
        applicationId &&
        subjectId.current &&
        (paymentAccepted || resumeCheckout)
          ? {
              applicationId,
              subjectId: subjectId.current,
              kind: paymentAccepted ? 'checkout' : 'recover',
              body: paymentAccepted ? paymentBody : null,
            }
          : null
      if (paymentRequest) setRedirectingToPayment(true)
      else setState({ pending: false, error: null, uncertain: false })
      saved(journey, paymentRequest)
    } catch (error) {
      setRedirectingToPayment(false)
      const uncertain = !error.status || error.status >= 500
      // Company field problems belong on the company step; keep uncertain
      // payment retries on the payment step.
      if (steppedPayment && !uncertain) onWizardPhaseChange?.('company')
      setState({
        pending: false,
        error,
        uncertain,
      })
      showFieldErrors(error)
    }
  }

  function setGeography(patch) {
    clearApiError()
    for (const [key, value] of Object.entries(patch)) {
      form.setValue(key, value, {
        shouldDirty: true,
        shouldValidate: form.formState.isSubmitted,
      })
    }
  }

  const { errors } = form.formState
  const conflictError =
    state.error?.status === 409 &&
    /VERSION_CONFLICT|SETUP_CHANGED/.test(state.error.code || '')
      ? state.error
      : null
  const formError = conflictError ? null : state.error

  async function continueToPaymentStep() {
    if (!coordinator || readOnly || redirectingToPayment) return
    const valid = await form.trigger()
    if (!valid) return
    // One click: save dirty company details, then advance.
    if (isDirty) {
      setState({ pending: true, error: null, uncertain: false })
      try {
        const values = form.getValues()
        coordinator.edit(companySetupPayload(values))
        await coordinator.save()
        form.reset(values)
        setState({ pending: false, error: null, uncertain: false })
      } catch (error) {
        setState({ pending: false, error, uncertain: false })
        showFieldErrors(error)
        return
      }
    }
    onWizardPhaseChange?.('celebrate')
  }

  if (phase === 'celebrate') {
    return (
      <SetupCelebration
        title="Company details look great"
        description="Taking you to billing next."
        continueLabel="Continue to billing"
        autoAdvanceMs={1400}
        onContinue={() => onWizardPhaseChange?.('payment')}
      />
    )
  }

  if (phase === 'payment' && (paymentPreview || resumeCheckout)) {
    return (
      <div className="company-setup-form w-full space-y-lg">
        <p className="muted m-0 max-w-form">
          Review billing terms, then finish setup to open your secure Stripe
          page.
        </p>
        <FormApiAlert error={formError} />
        <ConflictReview
          error={conflictError}
          path="/onboarding/setup"
          values={companySetupPayload(form.getValues())}
          onReview={async (current) => {
            try {
              const draft = form.getValues()
              const instance = factory.current(current)
              await instance.load()
              setCoordinator(instance)
              form.reset(draft)
              setState({ pending: false, error: null, uncertain: false })
            } catch (error) {
              setState({
                pending: false,
                error,
                uncertain: !error.status || error.status >= 500,
              })
            }
          }}
        />
        {paymentPreview && (
          <section
            className="company-setup-card w-full space-y-md"
            aria-label="Billing terms before continuing"
          >
            <div className="space-y-xs">
              <h3 className="m-0">Review your billing terms</h3>
              <p className="muted m-0">
                After you finish, your secure Stripe page will open
                automatically. Subscription start remains a separate
                confirmation.
              </p>
            </div>
            <CheckoutTerms
              preview={paymentPreview}
              subscriptionCheckout={false}
              checked={paymentAccepted}
              change={(checked) => {
                clearApiError()
                setAcceptedPayment(checked ? paymentKey : '')
              }}
              disabled={locked}
            />
          </section>
        )}
        {coordinator && (
          <div className="company-setup-card company-setup-card-muted w-full space-y-md">
            <p className="m-0">
              Finish completes your company details and opens your secure Stripe
              page automatically when ready.
            </p>
            <div className="actions">
              {steppedPayment && (
                <Action
                  variant="secondary"
                  disabled={completion.pending || redirectingToPayment}
                  onClick={() => onWizardPhaseChange?.('company')}
                >
                  Back to company details
                </Action>
              )}
              <Action
                disabled={
                  readOnly ||
                  isSubmitting ||
                  mutation.pending ||
                  completion.pending ||
                  redirectingToPayment ||
                  (paymentPreview && !paymentAccepted && !completion.uncertain)
                }
                onClick={finish}
              >
                {redirectingToPayment
                  ? 'Redirecting to payment…'
                  : completion.pending
                    ? 'Redirecting to payment…'
                    : completion.uncertain
                      ? 'Retry completion'
                      : 'Finish setup and continue to payment'}
              </Action>
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="company-setup-form w-full space-y-lg">
      <p className="muted m-0 max-w-form">
        Your workspace is managed by BookMySku. Add your business address and
        industry below.
      </p>
      {readOnly && (
        <p className="notice m-0">
          Company setup is now locked. Your entered details are preserved below
          for review; saving and completion are paused.
        </p>
      )}
      <FormApiAlert error={formError} />
      <AppFormProvider
        form={form}
        onSubmit={steppedPayment ? continueToPaymentStep : finish}
        animated={false}
        className="company-setup-card w-full space-y-md"
      >
        <fieldset disabled={fieldsLocked} className="m-0 min-w-0 border-0 p-0">
          {/* Two rows: industry and street, then country, state, city and
              postal code. The fields are in reading order for the Tab key. */}
          <div className="company-setup-grid">
            <FormTextField
              className="company-setup-industry"
              name="industry"
              label="Industry"
              placeholder="e.g. Promotional products"
              maxLength={100}
              required
              startHere
            />
            <FormTextField
              className="company-setup-line1"
              name="line1"
              label="Address line 1"
              placeholder="Street and number"
              autoComplete="address-line1"
              maxLength={160}
              required
            />
            <FormTextField
              className="company-setup-line2"
              name="line2"
              label="Address line 2 (optional)"
              placeholder="Suite, floor"
              autoComplete="address-line2"
              maxLength={160}
            />
            <div className="company-setup-quarter">
              <GeographyFields
                part="country"
                countries={countries}
                values={geographyValues}
                change={setGeography}
                errors={{ country: errors.country?.message }}
              />
            </div>
            <div className="company-setup-quarter">
              <GeographyFields
                part="state"
                requireState
                countries={countries}
                values={geographyValues}
                change={setGeography}
                errors={{ stateCode: errors.stateCode?.message }}
              />
            </div>
            <FormTextField
              className="company-setup-quarter"
              name="city"
              label="City"
              autoComplete="address-level2"
              maxLength={100}
              required
            />
            <FormTextField
              className="company-setup-quarter"
              name="postalCode"
              label={needsPostalCode ? 'Postal code' : 'Postal code (optional)'}
              autoComplete="postal-code"
              maxLength={24}
              required={needsPostalCode}
            />
          </div>
        </fieldset>
        <div className="company-setup-actions">
          <FormSubmitButton
            pendingLabel="Saving…"
            disabled={
              readOnly ||
              !coordinator ||
              mutation.pending ||
              redirectingToPayment
            }
            className="company-setup-submit w-auto"
          >
            {redirectingToPayment
              ? 'Redirecting to payment…'
              : completion.uncertain
                ? 'Try again'
                : steppedPayment
                  ? isDirty ? 'Save and continue to payment' : 'Continue to payment'
                  : 'Save and continue'}
          </FormSubmitButton>
        </div>
      </AppFormProvider>
      <ConflictReview
        error={conflictError}
        path="/onboarding/setup"
        values={companySetupPayload(form.getValues())}
        onReview={async (current) => {
          try {
            const draft = form.getValues()
            const instance = factory.current(current)
            await instance.load()
            setCoordinator(instance)
            form.reset(draft)
            setState({ pending: false, error: null, uncertain: false })
          } catch (error) {
            setState({
              pending: false,
              error,
              uncertain: !error.status || error.status >= 500,
            })
          }
        }}
      />
    </div>
  )
}
