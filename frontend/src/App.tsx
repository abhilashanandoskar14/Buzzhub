import { lazy, Suspense, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { RedirectAuthenticatedUser, RequireAdministrator, RequireAuthentication } from './auth/RouteGuards'
import AppShell from './components/AppShell'
import AuthLayout from './components/AuthLayout'
import LaunchScreen from './components/LaunchScreen'
import NavigationAudit from './components/NavigationAudit'
import {
  ForgotPasswordPage, MfaSetupPage, RegisterPage, ResetPasswordPage,
  SignInPage, VerifyEmailPage,
} from './pages/auth/AuthPages'

const launchStorageKey = 'buzzhub-launch-seen'

const HomePage = lazy(() => import('./pages/HomePage'))
const NewAnalysisPage = lazy(() => import('./pages/NewAnalysisPage'))
const ProjectsPage = lazy(() => import('./pages/ProjectsPage'))
const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage'))
const AiOutputConverterPage = lazy(() => import('./pages/AiOutputConverterPage'))
const ConfidenceReviewPage = lazy(() => import('./pages/ConfidenceReviewPage'))
const MasterDataPage = lazy(() => import('./pages/MasterDataPage'))
const UserAdministrationPage = lazy(() => import('./pages/UserAdministrationPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))
const HelpPage = lazy(() => import('./pages/HelpPage'))

function PageLoading() {
  return <div className="page-loading" role="status">Loading workspace...</div>
}

function App() {
  const [showLaunch, setShowLaunch] = useState(() => {
    const forceLaunch = new URLSearchParams(window.location.search).get('launch') === '1'
    return forceLaunch || window.sessionStorage.getItem(launchStorageKey) !== 'true'
  })

  const completeLaunch = () => {
    window.sessionStorage.setItem(launchStorageKey, 'true')
    setShowLaunch(false)
  }

  if (showLaunch) return <LaunchScreen onComplete={completeLaunch} />

  return (
    <>
      <NavigationAudit />
      <Suspense fallback={<PageLoading />}>
        <Routes>
        <Route path="/auth" element={<AuthLayout />}>
          <Route index element={<Navigate to="/auth/sign-in" replace />} />
          <Route element={<RedirectAuthenticatedUser />}>
            <Route path="sign-in" element={<SignInPage />} />
            <Route path="register" element={<RegisterPage />} />
            <Route path="verify-email" element={<VerifyEmailPage />} />
            <Route path="forgot-password" element={<ForgotPasswordPage />} />
            <Route path="reset-password" element={<ResetPasswordPage />} />
          </Route>
          <Route element={<RequireAuthentication />}><Route path="mfa-setup" element={<MfaSetupPage />} /></Route>
        </Route>

        <Route element={<RequireAuthentication />}>
          <Route element={<AppShell />}>
            <Route index element={<HomePage />} />
            <Route path="/new-analysis" element={<NewAnalysisPage />} />
            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/analytics" element={<AnalyticsPage />} />
            <Route path="/ai-output-converter" element={<AiOutputConverterPage />} />
            <Route path="/confidence-review" element={<ConfidenceReviewPage />} />
            <Route path="/master-data" element={<MasterDataPage />} />
            <Route element={<RequireAdministrator />}>
              <Route path="/user-administration" element={<UserAdministrationPage />} />
            </Route>
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/help" element={<HelpPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
        </Routes>
      </Suspense>
    </>
  )
}

export default App
