/**
 * Espace patiente (`/portal/*`). La patiente ne voit que ce que le soignant a partagé :
 * consultations partagées (synthèse), consignes visibles, prescriptions partagées,
 * documents partagés ou déposés par elle. Compte non relié : liaison par code.
 */
import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAction, useQuery } from "../../api/hooks";
import type { PortalProfile, PortalRecord, SelfReportCategory } from "../../api/types";
import { useAuth, useUser } from "../../auth/AuthContext";
import { Badge, Button, ButtonLink, Card, CardHeader, DescriptionList, EmptyState, ErrorState, FormActions, FormError, FormGrid, Modal, Notice, PageHeader, SelectField, Skeleton, Tabs, TextArea, TextField, useToast } from "../../components/ui";
import { formatDate, formatDateLong, formatDateTime, formatRelative, formatSize, formatTime, gestationalAge, lmpFromDueDate } from "../../lib/format";
import { newId } from "../../lib/id";
import { APPOINTMENT_STATUS, CONSULTATION_KIND_LABELS, DOCUMENT_CATEGORY_LABELS, SELF_REPORT_LABELS, TIMELINE_LABELS, optionsOf } from "../../lib/labels";
import { UploadModal } from "../shared/UploadForm";

function LinkAccount() {
  const { setUser } = useAuth();
  const toast = useToast();
  const action = useAction(async (code: string) => {
    await api.portal.link(code);
    return api.auth.me();
  }, {
    onSuccess: (user) => {
      setUser(user);
      toast("Votre compte est relié à votre dossier.", "success");
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("code") ?? "").trim();
    if (code) void action.run(code);
  }
  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader title="Relier votre compte à votre dossier" icon="link" />
      <p className="text-base text-ink-soft">
        Demandez à votre sage-femme ou infirmier·ère un code de liaison. Il est valable peu de temps et ne sert qu'une fois.
      </p>
      <form onSubmit={submit} noValidate className="mt-5 space-y-4">
        <TextField label="Code de liaison" name="code" required autoComplete="one-time-code" inputMode="text" className="max-w-xs" error={action.fieldErrors.code} />
        <FormError message={action.error} />
        <Button type="submit" variant="primary" loading={action.busy}>
          Relier mon compte
        </Button>
      </form>
    </Card>
  );
}

/** Âge gestationnel (SA + jours) déduit du terme prévu, si la grossesse est en cours. */
function pregnancyProgress(dueDate: string | null | undefined) {
  const ga = gestationalAge(lmpFromDueDate(dueDate));
  if (!ga) return null;
  return { ...ga, percent: Math.min(100, Math.round(((ga.weeks * 7 + ga.days) / 280) * 100)) };
}

function PregnancyCard({ pregnancy }: { pregnancy: PortalRecord["pregnancies"][number] | undefined }) {
  const progress = pregnancyProgress(pregnancy?.estimated_due_date);
  return (
    <Card>
      <CardHeader title="Suivi de grossesse" icon="baby" />
      {!pregnancy ? (
        <p className="text-base text-ink-muted">Aucune grossesse en cours enregistrée par votre équipe soignante.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-md">
            {progress ? (
              <>
                <strong className="text-xl font-semibold tabular">
                  {progress.weeks} SA{progress.days ? ` + ${progress.days} j` : ""}
                </strong>{" "}
                <span className="text-ink-muted">(semaines d'aménorrhée)</span>
              </>
            ) : (
              <Badge tone="accent">Grossesse en cours</Badge>
            )}
          </p>
          {progress && (
            <div className="h-2 overflow-hidden rounded-full bg-canvas" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Avancement de la grossesse">
              <div className="h-full rounded-full bg-accent-500" style={{ width: `${progress.percent}%` }} />
            </div>
          )}
          <p className="text-base text-ink-soft">
            {pregnancy.estimated_due_date ? `Terme prévu le ${formatDateLong(pregnancy.estimated_due_date)}.` : "Terme non encore renseigné par votre équipe."}
          </p>
        </div>
      )}
    </Card>
  );
}

export function PatientHome() {
  const user = useUser();
  const linked = Boolean(user.patient_id);
  const record = useQuery(() => api.portal.record(), [], { enabled: linked, tags: ["portal"] });
  const appointments = useQuery(() => api.appointments.list({ upcoming: "true", ordering: "date", page_size: 20 }), [], { tags: ["appointments"] });
  const notifications = useQuery(() => api.notifications.list({ page_size: 5 }), [], { tags: ["notifications"] });
  const reports = useQuery(() => api.portal.selfReports(), [], { enabled: linked, tags: ["portal-reports"] });

  if (!linked) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Mon espace santé" title={`Bonjour ${user.first_name}`} description="Votre compte n'est pas encore relié à votre dossier médical." />
        <LinkAccount />
      </div>
    );
  }

  const data = record.data;
  const pregnancy = data?.pregnancies.find((item) => item.state === "ongoing");
  const upcoming = (appointments.data?.results ?? [])
    .filter((item) => item.status === "confirmed" || item.status === "requested")
    .sort((a, b) => (a.scheduled_start ?? a.requested_start).localeCompare(b.scheduled_start ?? b.requested_start));
  const confirmed = upcoming.find((item) => item.status === "confirmed");
  const pendingRequests = upcoming.filter((item) => item.status === "requested").length;
  const activePrescriptions = (data?.prescriptions ?? []).filter((item) => !item.stopped_at);
  const unreadReports = (reports.data ?? []).filter((item) => !item.reviewed_at).length;
  const unreadNotifications = (notifications.data?.results ?? []).filter((item) => !item.is_read).length;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={data?.profile.structure_name ?? "Mon espace santé"}
        title={`Bonjour ${user.first_name}`}
        description="Votre suivi, vos rendez-vous et les informations partagées par votre équipe soignante."
        actions={
          <>
            <ButtonLink to="/rendez-vous" icon="calendar" variant="primary">
              Demander un rendez-vous
            </ButtonLink>
            <ButtonLink to="/messagerie" icon="messages">
              Messagerie
            </ButtonLink>
          </>
        }
      />
      <Notice tone="danger" icon="alert" title="En cas d'urgence">
        Saignements, fortes douleurs, fièvre, perte de liquide, baisse des mouvements du bébé : rendez-vous immédiatement au centre de santé le plus proche. Les
        messages envoyés depuis votre espace ne sont pas lus en continu.
      </Notice>

      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader
            title="Prochain rendez-vous"
            icon="calendar"
            actions={
              <ButtonLink to="/rendez-vous" size="sm" variant="ghost" iconRight="arrowRight">
                Mes rendez-vous
              </ButtonLink>
            }
          />
          {appointments.error ? (
            <ErrorState error={appointments.error} onRetry={appointments.reload} />
          ) : !appointments.data ? (
            <Skeleton />
          ) : !confirmed && upcoming.length === 0 ? (
            <EmptyState
              compact
              icon="calendar"
              title="Aucun rendez-vous à venir"
              action={
                <ButtonLink to="/rendez-vous" size="sm" variant="primary">
                  Demander un rendez-vous
                </ButtonLink>
              }
            />
          ) : (
            <div className="space-y-4">
              {confirmed ? (
                <div className="flex flex-wrap items-center gap-4 rounded-[var(--radius-card)] bg-brand-50 p-4">
                  <span className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-[10px] bg-surface text-brand-800 shadow-[var(--shadow-card)]">
                    <span className="text-2xs font-semibold uppercase">
                      {new Intl.DateTimeFormat("fr-FR", { month: "short" }).format(new Date(confirmed.scheduled_start ?? confirmed.requested_start))}
                    </span>
                    <span className="text-xl leading-none font-semibold tabular">{new Date(confirmed.scheduled_start ?? confirmed.requested_start).getDate()}</span>
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-md font-semibold text-brand-900">{formatDateLong(confirmed.scheduled_start ?? confirmed.requested_start)} à {formatTime(confirmed.scheduled_start ?? confirmed.requested_start)}</span>
                    <span className="block text-sm text-brand-800/80">
                      {confirmed.structure_name}
                      {confirmed.reason ? ` · ${confirmed.reason}` : ""}
                    </span>
                  </span>
                  <Badge tone="success">Confirmé</Badge>
                </div>
              ) : (
                <p className="text-base text-ink-muted">Aucun rendez-vous confirmé pour le moment.</p>
              )}
              {upcoming.filter((item) => item !== confirmed).length > 0 && (
                <ul className="-my-1 divide-y divide-line">
                  {upcoming
                    .filter((item) => item !== confirmed)
                    .slice(0, 3)
                    .map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                        <span className="min-w-0">
                          <span className="ui-row-title">{formatDateTime(item.scheduled_start ?? item.requested_start)}</span>
                          <span className="ui-row-meta">
                            {item.structure_name}
                            {item.reason ? ` · ${item.reason}` : ""}
                          </span>
                        </span>
                        <Badge tone={APPOINTMENT_STATUS[item.status].tone}>{APPOINTMENT_STATUS[item.status].label}</Badge>
                      </li>
                    ))}
                </ul>
              )}
              {pendingRequests > 0 && <p className="text-sm text-ink-muted">{pendingRequests} demande(s) en attente de réponse de votre équipe.</p>}
            </div>
          )}
        </Card>
        {record.error ? null : !data ? (
          <Card>
            <Skeleton lines={4} />
          </Card>
        ) : (
          <PregnancyCard pregnancy={pregnancy} />
        )}
      </div>

      {record.error ? (
        <ErrorState error={record.error} onRetry={record.reload} />
      ) : !data ? (
        <Card>
          <Skeleton lines={5} />
        </Card>
      ) : (
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="min-w-0 space-y-6 xl:col-span-2">
            <Card>
              <CardHeader
                title="Mes dernières consultations"
                subtitle="Synthèses partagées par votre soignant"
                icon="clipboard"
                actions={<ButtonLink to="/mon-dossier?section=consultations" size="sm" variant="ghost" iconRight="arrowRight">Historique</ButtonLink>}
              />
              {data.consultations.length === 0 ? (
                <EmptyState compact icon="clipboard" title="Aucune consultation partagée" description="Votre soignant choisit les consultations dont la synthèse apparaît ici." />
              ) : (
                <ul className="ui-list">
                  {data.consultations.slice(0, 3).map((item) => (
                    <li key={item.id}>
                      <p className="font-semibold">
                        {CONSULTATION_KIND_LABELS[item.kind]} · {formatDateLong(item.occurred_at)}
                      </p>
                      <p className="text-sm text-ink-muted">{item.structure_name}</p>
                      {item.patient_summary && <p className="mt-1 line-clamp-3 whitespace-pre-line text-base">{item.patient_summary}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader title="Recommandations de votre équipe" subtitle="Consignes partagées par les professionnels qui vous suivent" icon="info" />
              {data.instructions.length === 0 ? (
                <p className="text-base text-ink-muted">Aucune consigne partagée pour le moment.</p>
              ) : (
                <ul className="ui-list">
                  {data.instructions.slice(0, 4).map((item) => (
                    <li key={item.id}>
                      <p className="font-semibold">{item.title}</p>
                      <p className="whitespace-pre-line text-base">{item.content}</p>
                      <p className="text-xs text-ink-muted">Transmise le {formatDate(item.created_at)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="min-w-0 space-y-6">

            <Card>
              <CardHeader
                title="Traitements en cours"
                icon="pill"
                actions={<ButtonLink to="/mon-dossier?section=traitements" size="sm" variant="ghost" iconRight="arrowRight">Détail</ButtonLink>}
              />
              {activePrescriptions.length === 0 ? (
                <p className="text-base text-ink-muted">Aucun traitement partagé en cours.</p>
              ) : (
                <ul className="ui-list">
                  {activePrescriptions.map((item) => (
                    <li key={item.id}>
                      <p className="font-semibold">{item.medication}</p>
                      <p className="text-base">{[item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")}</p>
                      {item.instructions && <p className="text-sm text-ink-soft">{item.instructions}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader
                title="Notifications récentes"
                subtitle={notifications.data ? (unreadNotifications ? `${unreadNotifications} non lue(s)` : "Tout est lu") : undefined}
                icon="bell"
                actions={<ButtonLink to="/notifications" size="sm" variant="ghost" iconRight="arrowRight">Toutes</ButtonLink>}
              />
              {notifications.error ? (
                <ErrorState error={notifications.error} onRetry={notifications.reload} />
              ) : !notifications.data ? (
                <Skeleton lines={2} />
              ) : notifications.data.results.length === 0 ? (
                <p className="text-base text-ink-muted">Aucune notification.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {notifications.data.results.map((item) => (
                    <li key={item.id} className="py-2.5">
                      <p className={`text-base ${item.is_read ? "" : "font-semibold"}`}>{item.title}</p>
                      <p className="text-sm text-ink-muted">{formatRelative(item.created_at)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card>
              <CardHeader
                title="Mes déclarations"
                subtitle={reports.data ? (unreadReports ? `${unreadReports} pas encore prise(s) en compte` : "Toutes prises en compte par l'équipe") : undefined}
                icon="clipboard"
                actions={<ButtonLink to="/mes-messages" size="sm" variant="ghost" iconRight="arrowRight">Ouvrir</ButtonLink>}
              />
              {reports.error ? (
                <ErrorState error={reports.error} onRetry={reports.reload} />
              ) : !reports.data ? (
                <Skeleton lines={2} />
              ) : reports.data.length === 0 ? (
                <p className="text-base text-ink-muted">Vous n'avez encore rien transmis à votre équipe.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {reports.data.slice(0, 3).map((report) => (
                    <li key={report.id} className="flex items-start justify-between gap-3 py-2.5">
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-ink-muted">
                          {SELF_REPORT_LABELS[report.category]} · {formatRelative(report.created_at)}
                        </span>
                        <span className="line-clamp-2 text-base">{report.content}</span>
                      </span>
                      {report.reviewed_at ? <Badge tone="success">Lu</Badge> : <Badge tone="neutral">Non lu</Badge>}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function ProfileEditor({ profile }: { profile: PortalProfile }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const action = useAction((changes: Parameters<typeof api.portal.updateProfile>[1]) => api.portal.updateProfile(profile, changes), {
    invalidates: ["portal"],
    onSuccess: () => {
      setOpen(false);
      toast("Coordonnées mises à jour.", "success");
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "").trim();
    void action.run({
      phone: value("phone"),
      locality: value("locality"),
      emergency_contact_name: value("emergency_contact_name"),
      emergency_contact_phone: value("emergency_contact_phone"),
    });
  }
  return (
    <>
      <Button size="sm" icon="edit" onClick={() => setOpen(true)}>
        Modifier mes coordonnées
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Mes coordonnées">
        <form onSubmit={submit} noValidate className="space-y-5">
          <FormGrid>
            <TextField label="Téléphone" name="phone" type="tel" defaultValue={profile.phone} error={action.fieldErrors.phone} optional />
            <TextField label="Localité" name="locality" defaultValue={profile.locality} error={action.fieldErrors.locality} optional />
            <TextField label="Personne à prévenir" name="emergency_contact_name" defaultValue={profile.emergency_contact_name} optional />
            <TextField label="Son téléphone" name="emergency_contact_phone" type="tel" defaultValue={profile.emergency_contact_phone} optional />
          </FormGrid>
          <FormError message={action.error} />
          <FormActions>
            <Button onClick={() => setOpen(false)}>Annuler</Button>
            <Button type="submit" variant="primary" loading={action.busy}>
              Enregistrer
            </Button>
          </FormActions>
        </form>
      </Modal>
    </>
  );
}

function NotLinked() {
  return (
    <EmptyState
      icon="link"
      title="Compte non relié"
      description="Reliez votre compte à votre dossier depuis l'accueil, avec le code remis par votre équipe soignante."
      action={<ButtonLink to="/" variant="primary">Aller à l'accueil</ButtonLink>}
    />
  );
}

type RecordSection = "identite" | "grossesse" | "consultations" | "traitements" | "historique";

const RECORD_SECTIONS: { value: RecordSection; label: string }[] = [
  { value: "identite", label: "Identité & coordonnées" },
  { value: "grossesse", label: "Suivi de grossesse" },
  { value: "consultations", label: "Consultations" },
  { value: "traitements", label: "Traitements & consignes" },
  { value: "historique", label: "Historique" },
];

export function MyRecordPage() {
  const user = useUser();
  const [params, setParams] = useSearchParams();
  const record = useQuery(() => api.portal.record(), [], { enabled: Boolean(user.patient_id), tags: ["portal"] });
  const timeline = useQuery(() => api.portal.timeline(), [], { enabled: Boolean(user.patient_id), tags: ["portal"] });
  if (!user.patient_id) return <NotLinked />;
  const section = (RECORD_SECTIONS.some((item) => item.value === params.get("section")) ? params.get("section") : "identite") as RecordSection;
  const setSection = (value: RecordSection) => setParams(value === "identite" ? {} : { section: value }, { replace: true });
  const data = record.data;
  const ongoing = data?.pregnancies.find((item) => item.state === "ongoing");
  const ended = data?.pregnancies.filter((item) => item.state === "ended") ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Mon dossier"
        eyebrow={data ? `Dossier n° ${data.profile.record_number}` : undefined}
        description="Les informations que votre équipe soignante a choisi de partager avec vous."
      />
      <Tabs label="Sections du dossier" tabs={RECORD_SECTIONS} value={section} onChange={setSection} />
      {record.error ? (
        <ErrorState error={record.error} onRetry={record.reload} />
      ) : !data ? (
        <Card>
          <Skeleton lines={6} />
        </Card>
      ) : (
        <div role="tabpanel">
          {section === "identite" && (
            <div className="grid gap-5 xl:grid-cols-2">
              <Card>
                <CardHeader title="Identité" icon="user" />
                <DescriptionList
                  items={[
                    { label: "Nom", value: `${data.profile.first_name} ${data.profile.last_name}` },
                    { label: "Date de naissance", value: formatDate(data.profile.birth_date) },
                    { label: "N° de dossier", value: data.profile.record_number },
                    { label: "Structure de suivi", value: data.profile.structure_name },
                  ]}
                />
                <p className="mt-4 text-sm text-ink-muted">Une erreur sur votre identité ? Signalez-la à votre équipe soignante, qui seule peut la corriger.</p>
              </Card>
              <Card>
                <CardHeader title="Coordonnées" icon="phone" actions={<ProfileEditor profile={data.profile} />} />
                <DescriptionList
                  items={[
                    { label: "Téléphone", value: data.profile.phone || "—" },
                    { label: "Localité", value: data.profile.locality || "—" },
                    { label: "Personne à prévenir", value: data.profile.emergency_contact_name || "—" },
                    { label: "Son téléphone", value: data.profile.emergency_contact_phone || "—" },
                  ]}
                />
              </Card>
              <div className="xl:col-span-2">
                <Notice tone="info" title="Informations médicales détaillées">
                  Vos antécédents, votre profil médical et vos résultats d'examens sont conservés dans votre dossier par l'équipe soignante. Ils ne sont pas affichés
                  dans votre espace : parlez-en avec votre sage-femme ou votre infirmier·ère.
                </Notice>
              </div>
            </div>
          )}

          {section === "grossesse" && (
            <div className="grid gap-5 xl:grid-cols-2">
              <PregnancyCard pregnancy={ongoing} />
              <Card>
                <CardHeader title="Grossesses précédentes" icon="history" />
                {ended.length === 0 ? (
                  <p className="text-base text-ink-muted">Aucune grossesse précédente enregistrée.</p>
                ) : (
                  <p className="text-base">{ended.length} grossesse(s) précédente(s) enregistrée(s) dans votre dossier.</p>
                )}
              </Card>
            </div>
          )}

          {section === "consultations" && (
            <Card>
              <CardHeader title="Mes consultations" subtitle="Seules les consultations dont votre soignant a partagé la synthèse apparaissent ici." icon="clipboard" />
              {data.consultations.length === 0 ? (
                <EmptyState compact icon="clipboard" title="Aucune consultation partagée" />
              ) : (
                <ul className="ui-list">
                  {data.consultations.map((item) => (
                    <li key={item.id}>
                      <p className="font-semibold">
                        {CONSULTATION_KIND_LABELS[item.kind]} · {formatDateLong(item.occurred_at)}
                      </p>
                      <p className="text-sm text-ink-muted">{item.structure_name}</p>
                      {item.patient_summary ? (
                        <p className="mt-1 whitespace-pre-line text-base">{item.patient_summary}</p>
                      ) : (
                        <p className="mt-1 text-sm text-ink-muted">Pas de synthèse rédigée pour cette consultation.</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {section === "traitements" && (
            <div className="grid gap-5 xl:grid-cols-2">
              <Card>
                <CardHeader title="Prescriptions" icon="pill" />
                {data.prescriptions.length === 0 ? (
                  <p className="text-base text-ink-muted">Aucune prescription partagée.</p>
                ) : (
                  <ul className="ui-list">
                    {data.prescriptions.map((item) => (
                      <li key={item.id}>
                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                          {item.medication}
                          {item.stopped_at ? <Badge tone="muted">Arrêtée le {formatDate(item.stopped_at)}</Badge> : <Badge tone="success">En cours</Badge>}
                        </p>
                        <p className="text-base">{[item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")}</p>
                        {item.instructions && <p className="text-sm text-ink-soft">{item.instructions}</p>}
                        <p className="text-xs text-ink-muted">Prescrite le {formatDate(item.created_at)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Card>
                <CardHeader title="Consignes" icon="info" />
                {data.instructions.length === 0 ? (
                  <p className="text-base text-ink-muted">Aucune consigne.</p>
                ) : (
                  <ul className="ui-list">
                    {data.instructions.map((item) => (
                      <li key={item.id}>
                        <p className="font-semibold">{item.title}</p>
                        <p className="whitespace-pre-line text-base">{item.content}</p>
                        <p className="text-xs text-ink-muted">{formatDate(item.created_at)}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          )}

          {section === "historique" && (
            <Card>
              <CardHeader title="Historique de mon suivi" subtitle="Événements partagés, du plus récent au plus ancien" icon="clock" />
              {timeline.error ? (
                <ErrorState error={timeline.error} onRetry={timeline.reload} />
              ) : !timeline.data ? (
                <Skeleton />
              ) : timeline.data.results.length === 0 ? (
                <p className="text-base text-ink-muted">Aucun événement.</p>
              ) : (
                <ol className="ui-timeline">
                  {timeline.data.results.map((event) => (
                    <li key={`${event.type}-${event.id}`}>
                      <p className="text-base">
                        <span className="font-semibold">{TIMELINE_LABELS[event.type] ?? event.type}</span> · {event.title}
                      </p>
                      <p className="text-sm text-ink-muted">
                        {formatDateLong(event.occurred_at)} · {formatTime(event.occurred_at)}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

export function MyDocumentsPage() {
  const user = useUser();
  const toast = useToast();
  const docs = useQuery(() => api.portal.documents(), [], { enabled: Boolean(user.patient_id), tags: ["portal-documents"] });
  const [uploading, setUploading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const upload = useAction((form: FormData) => api.portal.uploadDocument(form), {
    invalidates: ["portal-documents", "portal"],
    onSuccess: () => {
      setUploading(false);
      toast("Document déposé. Votre équipe soignante pourra le consulter.", "success");
    },
  });
  if (!user.patient_id) return <NotLinked />;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Mes documents"
        description="Documents partagés par votre équipe et documents que vous avez déposés (photo d'un résultat, compte rendu…)."
        actions={
          <Button variant="primary" icon="upload" onClick={() => setUploading(true)}>
            Déposer un document
          </Button>
        }
      />
      <FormError message={downloadError} />
      <Card padded={false}>
        {docs.error ? (
          <ErrorState error={docs.error} onRetry={docs.reload} />
        ) : !docs.data ? (
          <div className="p-5">
            <Skeleton />
          </div>
        ) : docs.data.length === 0 ? (
          <EmptyState icon="file" title="Aucun document" />
        ) : (
          <ul className="divide-y divide-line">
            {docs.data.map((doc) => (
              <li key={doc.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div>
                  <p className="font-semibold">
                    {doc.title} <Badge tone="neutral">{DOCUMENT_CATEGORY_LABELS[doc.category]}</Badge> {doc.origin === "patient" && <Badge tone="accent">Déposé par moi</Badge>}
                  </p>
                  <p className="text-sm text-ink-muted">
                    {formatDateTime(doc.created_at)} · {formatSize(doc.size_bytes)}
                  </p>
                </div>
                <Button
                  size="sm"
                  icon="download"
                  onClick={() => {
                    setDownloadError("");
                    api.portal.downloadDocument(doc).catch((error: Error) => setDownloadError(error.message));
                  }}
                >
                  Télécharger
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {uploading && (
        <UploadModal
          title="Déposer un document"
          onClose={() => setUploading(false)}
          busy={upload.busy}
          error={upload.error}
          fieldErrors={upload.fieldErrors}
          onSubmit={(form) => {
            form.set("id", newId());
            void upload.run(form);
          }}
        />
      )}
    </div>
  );
}

export function MyMessagesPage() {
  const user = useUser();
  const toast = useToast();
  const reports = useQuery(() => api.portal.selfReports(), [], { enabled: Boolean(user.patient_id), tags: ["portal-reports"] });
  const [category, setCategory] = useState<SelfReportCategory>("symptom");
  const [content, setContent] = useState("");
  const [id, setId] = useState(newId);
  const send = useAction(() => api.portal.createSelfReport({ id, category, content: content.trim() }), {
    invalidates: ["portal-reports"],
    onSuccess: () => {
      setContent("");
      setId(newId());
      toast("Message transmis à votre équipe soignante.", "success");
    },
  });
  if (!user.patient_id) return <NotLinked />;
  return (
    <div className="space-y-5">
      <PageHeader
        title="Mes déclarations"
        description="Signalez un symptôme, une mesure, posez une question ou transmettez une information à votre équipe soignante. Pour échanger directement, utilisez la messagerie."
      />
      <Notice tone="danger" icon="alert" title="Ce n'est pas un service d'urgence">
        En cas de saignement, de douleurs fortes, de fièvre ou de malaise, rendez-vous immédiatement au centre de santé ou appelez les secours.
      </Notice>
      <Card>
        <CardHeader title="Nouvelle déclaration" icon="clipboard" />
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (content.trim()) void send.run();
          }}
        >
          <SelectField label="Type" value={category} onChange={(event) => setCategory(event.target.value as SelfReportCategory)} options={optionsOf(SELF_REPORT_LABELS)} className="sm:max-w-xs" />
          <TextArea label="Message" value={content} onChange={(event) => setContent(event.target.value)} rows={4} required maxLength={4000} error={send.fieldErrors.content} />
          <FormError message={send.error} />
          <FormActions>
            <Button type="submit" variant="primary" icon="send" loading={send.busy} disabled={!content.trim()}>
              Envoyer
            </Button>
          </FormActions>
        </form>
      </Card>
      <Card>
        <CardHeader title="Déclarations envoyées" icon="list" />
        {reports.error ? (
          <ErrorState error={reports.error} onRetry={reports.reload} />
        ) : !reports.data ? (
          <Skeleton />
        ) : reports.data.length === 0 ? (
          <p className="text-base text-ink-muted">Aucun message envoyé.</p>
        ) : (
          <ul className="ui-list">
            {reports.data.map((report) => (
              <li key={report.id}>
                <p className="text-sm font-semibold text-ink-muted">
                  {SELF_REPORT_LABELS[report.category]} · {formatRelative(report.created_at)}{" "}
                  {report.reviewed_at ? <Badge tone="success">Lu par l'équipe</Badge> : <Badge tone="neutral">Non lu</Badge>}
                </p>
                <p className="mt-1 whitespace-pre-line text-base">{report.content}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-sm text-ink-muted">
        Pour un rendez-vous, utilisez la page <Link to="/rendez-vous" className="font-semibold text-brand-700 hover:underline">Rendez-vous</Link>.
      </p>
    </div>
  );
}
