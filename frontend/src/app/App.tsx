/**
 * Routage de l'application.
 *
 * Chaque route protégée déclare les rôles autorisés. Ce contrôle n'est qu'un confort
 * d'interface : le backend reste seul juge des permissions (un accès refusé par l'API
 * est affiché comme tel, jamais contourné).
 */
import type { ReactNode } from "react";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import type { Role } from "../api/types";
import { AuthProvider, useAuth, useUser } from "../auth/AuthContext";
import { ButtonLink, EmptyState, Spinner, ToastProvider } from "../components/ui";
import { AuditPage } from "../features/admin/AuditPage";
import { EmergencyPage } from "../features/admin/EmergencyPage";
import { StructuresPage } from "../features/admin/StructuresPage";
import { UsersPage } from "../features/admin/UsersPage";
import { AppointmentsPage } from "../features/appointments/AppointmentsPage";
import { LoginPage, RegisterPage } from "../features/auth/AuthPages";
import { AlertsInbox, SelfReportsInbox } from "../features/care/Inboxes";
import { AdminHome, ClinicianHome, SpecialistHome, SuperAdminHome } from "../features/dashboard/Homes";
import { StatsPage } from "../features/dashboard/StatsPage";
import { NotificationsPage } from "../features/notifications/NotificationsPage";
import { MessagingPage } from "../features/messaging/MessagingPage";
import { OfflinePage } from "../features/offline/OfflinePage";
import { PatientRecordPage } from "../features/patients/PatientRecordPage";
import { PatientsPage } from "../features/patients/PatientsPage";
import { MyDocumentsPage, MyMessagesPage, MyRecordPage, PatientHome } from "../features/portal/PortalPages";
import { ProfilePage } from "../features/profile/ProfilePage";
import { TeleDetailPage } from "../features/tele/TeleDetailPage";
import { TeleListPage } from "../features/tele/TeleListPage";
import { TeleNewPage } from "../features/tele/TeleNewPage";
import { OfflineProvider } from "../offline/OfflineContext";
import { AppShell } from "./AppShell";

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
