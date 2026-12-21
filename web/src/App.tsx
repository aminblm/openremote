import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/layout';
import { NotFound, RequireAdmin, RequireAuth } from './components/guards';
import { JobsPage } from './pages/JobsPage';
import { JobDetailPage } from './pages/JobDetailPage';
import { ApplyPage } from './pages/ApplyPage';
import { CompaniesPage } from './pages/CompaniesPage';
import { CompanyDetailPage } from './pages/CompanyDetailPage';
import { SavedJobsPage } from './pages/SavedJobsPage';
import { AccountPage } from './pages/AccountPage';
import { CandidateProfilePage } from './pages/CandidateProfilePage';
import { MyApplicationsPage } from './pages/MyApplicationsPage';
import {
  ForgotPasswordPage,
  LoginPage,
  RegisterPage,
  ResetPasswordPage,
} from './pages/AuthPages';
import { VerifyOtpPage } from './pages/VerifyOtpPage';
import { ConsolePage } from './pages/console/ConsolePage';
import { ConsoleLayout } from './pages/console/ConsoleLayout';
import { ConsoleJobsPage } from './pages/console/ConsoleJobsPage';
import { JobFormPage } from './pages/console/JobFormPage';
import { CompanyProfilePage } from './pages/console/CompanyProfilePage';
import { MembersPage } from './pages/console/MembersPage';
import { AnalyticsPage } from './pages/console/AnalyticsPage';
import { JobApplicationsPage } from './pages/console/JobApplicationsPage';
import { ApplicationDetailPage } from './pages/console/ApplicationDetailPage';
import { AdminLayout } from './pages/admin/AdminLayout';
import { ReportsPage } from './pages/admin/ReportsPage';
import { UsersPage } from './pages/admin/UsersPage';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<JobsPage />} />
        <Route path="jobs/:id" element={<JobDetailPage />} />
        <Route
          path="jobs/:id/apply"
          element={
            <RequireAuth>
              <ApplyPage />
            </RequireAuth>
          }
        />
        <Route path="companies" element={<CompaniesPage />} />
        <Route path="companies/:id" element={<CompanyDetailPage />} />
        <Route
          path="saved-jobs"
          element={
            <RequireAuth>
              <SavedJobsPage />
            </RequireAuth>
          }
        />
        <Route
          path="account"
          element={
            <RequireAuth>
              <AccountPage />
            </RequireAuth>
          }
        />
        <Route
          path="account/profile"
          element={
            <RequireAuth>
              <CandidateProfilePage />
            </RequireAuth>
          }
        />
        <Route
          path="account/applications"
          element={
            <RequireAuth>
              <MyApplicationsPage />
            </RequireAuth>
          }
        />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route path="verify-otp" element={<VerifyOtpPage />} />

        <Route
          path="console"
          element={
            <RequireAuth>
              <ConsolePage />
            </RequireAuth>
          }
        />
        <Route
          path="console/:companyId"
          element={
            <RequireAuth>
              <ConsoleLayout />
            </RequireAuth>
          }
        >
          <Route index element={<Navigate to="jobs" replace />} />
          <Route path="jobs" element={<ConsoleJobsPage />} />
          <Route path="jobs/new" element={<JobFormPage />} />
          <Route path="jobs/:jobId/edit" element={<JobFormPage />} />
          <Route path="jobs/:jobId/applications" element={<JobApplicationsPage />} />
          <Route path="jobs/:jobId/applications/:applicationId" element={<ApplicationDetailPage />} />
          <Route path="profile" element={<CompanyProfilePage />} />
          <Route path="members" element={<MembersPage />} />
          <Route path="analytics" element={<AnalyticsPage />} />
        </Route>

        <Route
          path="admin"
          element={
            <RequireAdmin>
              <AdminLayout />
            </RequireAdmin>
          }
        >
          <Route index element={<Navigate to="reports" replace />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="users" element={<UsersPage />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return <AppRoutes />;
}
