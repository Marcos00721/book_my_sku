import { lazy, Suspense, useLayoutEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { applyTheme } from "./services/theme";
import { PageSpinner } from "./components/ui/Spinner";

import { WorkspaceProvider } from "./components/workspace/WorkspaceProvider";
import { WorkspaceLayout } from "./components/workspace/WorkspaceLayout";
import { SignedIn } from "./components/workspace/SignedIn";

const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((page) => ({ default: page.LoginPage })),
);
const LeadDetailPage = lazy(() =>
  import("./pages/workspace/LeadDetailPage").then((page) => ({ default: page.LeadDetailPage })),
);
const ContinuePage = lazy(() =>
  import("./pages/ContinuePage").then((page) => ({
    default: page.ContinuePage,
  })),
);
const AssistedPage = lazy(() =>
  import("./pages/AssistedPage").then((page) => ({
    default: page.AssistedWorkspacePage,
  })),
);
const AssistedAcceptPage = lazy(() =>
  import("./pages/AssistedPage").then((page) => ({
    default: page.AssistedAcceptPage,
  })),
);
const RegisterPage = lazy(() =>
  import("./pages/RegisterPage").then((page) => ({
    default: page.RegisterPage,
  })),
);
const InquiryFormPage = lazy(() =>
  import("./pages/InquiryFormPage").then((page) => ({ default: page.InquiryFormPage })),
);
const QuoteLinkPage = lazy(() =>
  import("./pages/QuoteLinkPage").then((page) => ({ default: page.QuoteLinkPage })),
);
const AccountHelpPage = lazy(() =>
  import("./pages/AccountHelpPage").then((page) => ({
    default: page.AccountHelpPage,
  })),
);
const ResetPasswordPage = lazy(() =>
  import("./pages/ResetPasswordPage").then((page) => ({
    default: page.ResetPasswordPage,
  })),
);
const AuthCallbackPage = lazy(() =>
  import("./pages/AuthCallbackPage").then((page) => ({
    default: page.AuthCallbackPage,
  })),
);
const BillingTermsPage = lazy(() =>
  import("./pages/BillingTermsPage").then((page) => ({
    default: page.BillingTermsPage,
  })),
);
const SetupPage = lazy(() =>
  import("./pages/SetupPage").then((page) => ({ default: page.SetupPage })),
);
const InvitationPage = lazy(() =>
  import("./pages/InvitationPage").then((page) => ({
    default: page.InvitationPage,
  })),
);
const AdminPage = lazy(() =>
  import("./pages/AdminPage").then((page) => ({ default: page.AdminPage })),
);
const OverviewPage = lazy(() =>
  import("./pages/workspace/OverviewPage").then((page) => ({
    default: page.OverviewPage,
  })),
);
const ClientsPage = lazy(() =>
  import("./pages/workspace/ClientsPage").then((page) => ({
    default: page.ClientsPage,
  })),
);
const ClientDetailPage = lazy(() =>
  import("./pages/workspace/ClientDetailPage").then((page) => ({
    default: page.ClientDetailPage,
  })),
);
const LeadsPage = lazy(() =>
  import("./pages/workspace/LeadsPage").then((page) => ({
    default: page.LeadsPage,
  })),
);
const ProjectsPage = lazy(() =>
  import("./pages/workspace/ProjectsPage").then((page) => ({ default: page.ProjectsPage })),
);
const ProjectDetailPage = lazy(() =>
  import("./pages/workspace/ProjectDetailPage").then((page) => ({ default: page.ProjectDetailPage })),
);
const ClientEditPage = lazy(() =>
  import("./pages/workspace/ClientEditPage").then((page) => ({
    default: page.ClientEditPage,
  })),
);
const TeamPage = lazy(() =>
  import("./pages/workspace/TeamPage").then((page) => ({
    default: page.TeamPage,
  })),
);
const RolesPage = lazy(() =>
  import("./pages/workspace/RolesPage").then((page) => ({
    default: page.RolesPage,
  })),
);
const BillingPage = lazy(() =>
  import("./pages/workspace/BillingPage").then((page) => ({
    default: page.BillingPage,
  })),
);
const SuppliersPage = lazy(() =>
  import("./pages/workspace/SuppliersPage").then((page) => ({
    default: page.SuppliersPage,
  })),
);
const SupplierDetailPage = lazy(() =>
  import("./pages/workspace/SupplierDetailPage").then((page) => ({
    default: page.SupplierDetailPage,
  })),
);
const MasterDataPage = lazy(() =>
  import("./pages/workspace/MasterDataPage").then((page) => ({
    default: page.MasterDataPage,
  })),
);
const ProductsPage = lazy(() =>
  import("./pages/workspace/CustomProductsPage").then((page) => ({
    default: page.CustomProductsPage,
  })),
);
const IntegrationsPage = lazy(() => import('./pages/workspace/IntegrationsPage').then(page => ({ default: page.IntegrationsPage })));
const StripeCallbackPage = lazy(() => import('./pages/workspace/StripeCallbackPage').then(page => ({ default: page.StripeCallbackPage })));
const InvoicePaymentReturnPage = lazy(() => import('./pages/workspace/InvoicePaymentReturnPage').then(page => ({ default: page.InvoicePaymentReturnPage })));
const SageCatalogPage = lazy(() => import('./pages/workspace/SageCatalogPage').then(page => ({ default: page.SageCatalogPage })));
const ProductDetailPage = lazy(() =>
  import("./pages/workspace/CustomProductDetailPage").then((page) => ({
    default: page.CustomProductDetailPage,
  })),
);
const ReportsPage = lazy(() => import('./pages/workspace/ReportsPage').then(page => ({ default: page.ReportsPage })));
const ReportDetailPage = lazy(() => import('./pages/workspace/ReportDetailPage').then(page => ({ default: page.ReportDetailPage })));
const DecorationMatricesPage = lazy(() =>
  import("./pages/workspace/DecorationMatricesPage").then((page) => ({
    default: page.DecorationMatricesPage,
  })),
);
const DecorationMatrixDetailPage = lazy(() =>
  import("./pages/workspace/DecorationMatricesPage").then((page) => ({
    default: page.DecorationMatrixDetailPage,
  })),
);

// Sign-in and onboarding are always light; the workspace uses the saved choice.
function RouteTheme() {
  const { pathname } = useLocation();
  useLayoutEffect(() => applyTheme(pathname), [pathname]);
  return null;
}

export default function App() {
  return (
    <>
    {/* Outside Suspense, so the theme is right while a page is still loading. */}
    <RouteTheme />
    <Suspense fallback={<PageSpinner />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/auth/callback" element={<AuthCallbackPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route
          path="/continue"
          element={
            <SignedIn>
              <ContinuePage />
            </SignedIn>
          }
        />
        <Route path="/assisted/accept" element={<AssistedAcceptPage />} />
        {/* The public lead form behind a workspace's private intake link. No sign-in. */}
        <Route path="/inquiry-forms/:token" element={<InquiryFormPage />} />
        {/* A client's quote approval link: /quote-preview#<secret>. No sign-in. */}
        <Route path="/quote-preview" element={<QuoteLinkPage />} />
        <Route
          path="/assisted"
          element={
            <SignedIn>
              <AssistedPage />
            </SignedIn>
          }
        />
        <Route path="/forgot-password" element={<AccountHelpPage />} />
        <Route
          path="/setup"
          element={
            <SignedIn>
              <SetupPage />
            </SignedIn>
          }
        />
        <Route path="/onboarding" element={<Navigate to="/setup" replace />} />
        <Route
          path="/billing/return"
          element={<SignedIn><SetupPage /></SignedIn>}
        />
        {/* Where the "Read recurring terms" link points. */}
        <Route path="/billing-terms" element={<BillingTermsPage />} />
        <Route path="/team/accept" element={<InvitationPage />} />
        <Route
          path="/admin"
          element={
            <SignedIn>
              <AdminPage />
            </SignedIn>
          }
        />
        <Route
          path="/app"
          element={
            <WorkspaceProvider>
              <WorkspaceLayout />
            </WorkspaceProvider>
          }
        >
          <Route index element={<OverviewPage />} />
          <Route path="leads" element={<LeadsPage />} />
          <Route path="leads/:leadId" element={<LeadDetailPage />} />
          <Route path="projects" element={<ProjectsPage />} />
          <Route path="projects/:reference" element={<ProjectDetailPage />} />
          <Route path="clients" element={<ClientsPage />} />
          <Route path="clients/:clientId/edit" element={<ClientEditPage />} />
          <Route path="clients/:clientId" element={<ClientDetailPage />} />
          <Route path="suppliers" element={<SuppliersPage />} />
          <Route
            path="suppliers/:supplierId"
            element={<SupplierDetailPage />}
          />
          <Route path="master-data" element={<MasterDataPage />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="products/sage" element={<SageCatalogPage />} />
          <Route path="integrations" element={<IntegrationsPage />} />
          <Route path="integrations/stripe/callback" element={<StripeCallbackPage />} />
          <Route path="invoice-payments/success" element={<InvoicePaymentReturnPage outcome="success" />} />
          <Route path="invoice-payments/cancel" element={<InvoicePaymentReturnPage outcome="cancel" />} />
          <Route path="integrations/:provider" element={<IntegrationsPage />} />
          {/* Microsoft sign-in returns here: /app/integrations/email/complete#mail-connect=<handle> */}
          <Route path="integrations/:provider/complete" element={<IntegrationsPage />} />
          {/* Old edit links open the product; editing happens there in a window. */}
          <Route path="products/:productId/edit" element={<ProductDetailPage />} />
          <Route path="products/:productId" element={<ProductDetailPage />} />
          <Route
            path="decoration-matrices"
            element={<DecorationMatricesPage />}
          />
          <Route
            path="decoration-matrices/:matrixId"
            element={<DecorationMatrixDetailPage />}
          />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="reports/:reportId" element={<ReportDetailPage />} />
          <Route path="team" element={<TeamPage />} />
          <Route path="roles" element={<RolesPage />} />
          <Route path="billing" element={<BillingPage />} />
          <Route path="*" element={<Navigate to="/app" replace />} />
        </Route>
        <Route path="/organizations/:organizationId/inquiries/:leadId" element={<WorkspaceProvider keepLoginDestination><WorkspaceLayout /></WorkspaceProvider>}>
          <Route index element={<LeadDetailPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Suspense>
    </>
  );
}
