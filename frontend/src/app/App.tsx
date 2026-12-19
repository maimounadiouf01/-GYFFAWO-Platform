/**
 * Routage de l'application.
 *
 * Chaque route protégée déclare les rôles autorisés. Ce contrôle n'est qu'un confort
 * d'interface : le backend reste seul juge des permissions (un accès refusé par l'API
 * est affiché comme tel, jamais contourné).
 */
import { lazy, Suspense, type ReactNode } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { Role } from "../api/types";
import { AuthProvider, useAuth, useUser } from "../auth/AuthContext";
import { ButtonLink, EmptyState, Spinner, ToastProvider } from "../components/ui";
import { LoginPage, RegisterPage } from "../features/auth/AuthPages";
import { AdminHome, ClinicianHome, SpecialistHome, SuperAdminHome } from "../features/dashboard/Homes";
import { OfflineProvider } from "../offline/OfflineContext";
import { AppShell } from "./AppShell";

// Pages chargées à la demande (découpage du bundle) ; connexion et accueil restent immédiats.
const AuditPage = lazy(() => import("../features/admin/AuditPage").then((m) => ({ default: m.AuditPage })));
const EmergencyPage = lazy(() => import("../features/admin/EmergencyPage").then((m) => ({ default: m.EmergencyPage })));
const StructuresPage = lazy(() => import("../features/admin/StructuresPage").then((m) => ({ default: m.StructuresPage })));
const UsersPage = lazy(() => import("../features/admin/UsersPage").then((m) => ({ default: m.UsersPage })));
const AppointmentsPage = lazy(() => import("../features/appointments/AppointmentsPage").then((m) => ({ default: m.AppointmentsPage })));
const AlertsInbox = lazy(() => import("../features/care/Inboxes").then((m) => ({ default: m.AlertsInbox })));
const SelfReportsInbox = lazy(() => import("../features/care/Inboxes").then((m) => ({ default: m.SelfReportsInbox })));
const StatsPage = lazy(() => import("../features/dashboard/StatsPage").then((m) => ({ default: m.StatsPage })));
const NotificationsPage = lazy(() => import("../features/notifications/NotificationsPage").then((m) => ({ default: m.NotificationsPage })));
const MessagingPage = lazy(() => import("../features/messaging/MessagingPage").then((m) => ({ default: m.MessagingPage })));
const OfflinePage = lazy(() => import("../features/offline/OfflinePage").then((m) => ({ default: m.OfflinePage })));
const PatientRecordPage = lazy(() => import("../features/patients/PatientRecordPage").then((m) => ({ default: m.PatientRecordPage })));
const PatientsPage = lazy(() => import("../features/patients/PatientsPage").then((m) => ({ default: m.PatientsPage })));
const MyDocumentsPage = lazy(() => import("../features/portal/PortalPages").then((m) => ({ default: m.MyDocumentsPage })));
const MyMessagesPage = lazy(() => import("../features/portal/PortalPages").then((m) => ({ default: m.MyMessagesPage })));
const MyRecordPage = lazy(() => import("../features/portal/PortalPages").then((m) => ({ default: m.MyRecordPage })));
const PatientHome = lazy(() => import("../features/portal/PortalPages").then((m) => ({ default: m.PatientHome })));
const ProfilePage = lazy(() => import("../features/profile/ProfilePage").then((m) => ({ default: m.ProfilePage })));
const TeleDetailPage = lazy(() => import("../features/tele/TeleDetailPage").then((m) => ({ default: m.TeleDetailPage })));
const TeleListPage = lazy(() => import("../features/tele/TeleListPage").then((m) => ({ default: m.TeleListPage })));
const TeleNewPage = lazy(() => import("../features/tele/TeleNewPage").then((m) => ({ default: m.TeleNewPage })));

const FIELD: Role[] = ["sage_femme", "infirmier"];
const CLINICIANS: Role[] = [...FIELD, "gynecologue"];
const RECORD_READERS: Role[] = [...CLINICIANS, "super_admin"];
const ADMINS: Role[] = ["admin", "super_admin"];
const PATIENT: Role[] = ["patiente"];

function Forbidden() {
  return (
    <EmptyState
      icon="lock"
      title="Accès non autorisé"
      description="Cette page n'est pas disponible pour votre profil."
      action={<ButtonLink to="/" variant="primary">Retour à l'accueil</ButtonLink>}
    />
  );
}

function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const user = useUser();
  return roles.includes(user.role) ? <>{children}</> : <Forbidden />;
}

function Home() {
  const user = useUser();
  switch (user.role) {
    case "sage_femme":
    case "infirmier":
      return <ClinicianHome />;
    case "gynecologue":
      return <SpecialistHome />;
    case "patiente":
      return <PatientHome />;
    case "admin":
      return <AdminHome />;
    case "super_admin":
      return <SuperAdminHome />;
  }
}

const guard = (roles: Role[], element: ReactNode) => <RequireRole roles={roles}>{element}</RequireRole>;

function ProtectedRoutes() {
  return (
    <AppShell>
      <Suspense fallback={<Spinner label="Chargement de la page…" />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/patientes" element={guard(RECORD_READERS, <PatientsPage />)} />
          <Route path="/patientes/:patientId" element={guard(RECORD_READERS, <PatientRecordPage />)} />
          <Route path="/alertes" element={guard(FIELD, <AlertsInbox />)} />
          <Route path="/declarations" element={guard(FIELD, <SelfReportsInbox />)} />
          <Route path="/rendez-vous" element={guard([...FIELD, "patiente"], <AppointmentsPage />)} />
          <Route path="/teleexpertise" element={guard(CLINICIANS, <TeleListPage />)} />
          <Route path="/teleexpertise/nouvelle" element={guard(FIELD, <TeleNewPage />)} />
          <Route path="/teleexpertise/:requestId" element={guard(CLINICIANS, <TeleDetailPage />)} />
          <Route path="/statistiques" element={guard([...FIELD, ...ADMINS], <StatsPage />)} />
          <Route path="/hors-ligne" element={guard(FIELD, <OfflinePage />)} />
          <Route path="/mon-dossier" element={guard(PATIENT, <MyRecordPage />)} />
          <Route path="/mes-documents" element={guard(PATIENT, <MyDocumentsPage />)} />
          <Route path="/mes-messages" element={guard(PATIENT, <MyMessagesPage />)} />
          <Route path="/utilisateurs" element={guard(ADMINS, <UsersPage />)} />
          <Route path="/structures" element={guard(ADMINS, <StructuresPage />)} />
          <Route path="/audit" element={guard(ADMINS, <AuditPage />)} />
          <Route path="/urgence" element={guard(["super_admin"], <EmergencyPage />)} />
          <Route path="/messagerie" element={<MessagingPage />} />
          <Route path="/messagerie/:conversationId" element={<MessagingPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/profil" element={<ProfilePage />} />
          <Route path="/connexion" element={<Navigate to="/" replace />} />
          <Route path="/inscription" element={<Navigate to="/" replace />} />
          <Route
            path="*"
            element={
              <EmptyState
                icon="search"
                title="Page introuvable"
                action={<ButtonLink to="/" variant="primary">Retour à l'accueil</ButtonLink>}
              />
            }
          />
        </Routes>
      </Suspense>
    </AppShell>
  );
}

function PublicRoutes() {
  const location = useLocation();
  return (
    <Routes>
      <Route path="/connexion" element={<LoginPage />} />
      <Route path="/inscription" element={<RegisterPage />} />
      <Route path="*" element={<Navigate to="/connexion" replace state={{ from: location.pathname }} />} />
    </Routes>
  );
}

function Gate() {
  const { user, restoring } = useAuth();
  if (restoring) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Spinner label="Ouverture de la session…" />
      </div>
    );
  }
  return user ? <ProtectedRoutes /> : <PublicRoutes />;
}

export function App() {
  return (
    <HashRouter>
      <ToastProvider>
        <AuthProvider>
          <OfflineProvider>
            <Gate />
          </OfflineProvider>
        </AuthProvider>
      </ToastProvider>
    </HashRouter>
  );
}
