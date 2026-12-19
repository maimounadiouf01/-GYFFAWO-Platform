/**
 * Espace patiente (`/portal/*`). La patiente ne voit que ce que le soignant a partagé :
 * consultations partagées (synthèse), consignes visibles, prescriptions partagées,
 * documents partagés ou déposés par elle. Compte non relié : liaison par code.
 */
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAction, useQuery } from "../../api/hooks";
import type { PortalProfile, SelfReportCategory } from "../../api/types";
import { useAuth, useUser } from "../../auth/AuthContext";
import { Badge, Button, ButtonLink, Card, CardHeader, DescriptionList, EmptyState, ErrorState, FormActions, FormError, FormGrid, Modal, Notice, PageHeader, SelectField, Skeleton, StatCard, TextArea, TextField, useToast } from "../../components/ui";
import { formatDate, formatDateLong, formatDateTime, formatRelative, formatSize, formatTime, gestationalAge } from "../../lib/format";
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
      <p className="text-[14px] text-ink-soft">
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

export function PatientHome() {
  const user = useUser();
  const record = useQuery(() => api.portal.record(), [], { enabled: Boolean(user.patient_id), tags: ["portal"] });
  const appointments = useQuery(() => api.appointments.list({ upcoming: "true", page_size: 3 }), [], { tags: ["appointments"] });

  if (!user.patient_id) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Mon espace santé" title={`Bonjour ${user.first_name}`} description="Votre compte n'est pas encore relié à votre dossier médical." />
        <LinkAccount />
      </div>
    );
  }

  const data = record.data;
  const pregnancy = data?.pregnancies.find((item) => item.state === "ongoing");
  const nextAppointment = appointments.data?.results.find((item) => item.status === "confirmed" || item.status === "requested");
  return (
    <div className="space-y-6">
      <PageHeader eyebrow={data?.profile.structure_name ?? "Mon espace santé"} title={`Bonjour ${user.first_name}`} description="Retrouvez les informations partagées par votre équipe soignante." />
      <Notice tone="danger" icon="alert" title="En cas d'urgence">
        Saignements, fortes douleurs, fièvre, perte de liquide, baisse des mouvements du bébé : rendez-vous immédiatement au centre de santé le plus proche. Les messages ne sont pas lus en temps réel.
      </Notice>
      {record.error ? (
        <ErrorState error={record.error} onRetry={record.reload} />
      ) : !data ? (
        <Card>
          <Skeleton />
        </Card>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Grossesse en cours"
              value={pregnancy?.estimated_due_date ? `Terme ${formatDate(pregnancy.estimated_due_date)}` : pregnancy ? "En cours" : "Non"}
              icon="baby"
              tone="accent"
              to="/mon-dossier"
            />
            <StatCard
              label="Prochain rendez-vous"
              value={nextAppointment ? formatDateTime(nextAppointment.scheduled_start ?? nextAppointment.requested_start) : "Aucun"}
              hint={nextAppointment ? APPOINTMENT_STATUS[nextAppointment.status].label : undefined}
              icon="calendar"
              to="/rendez-vous"
            />
            <StatCard label="Documents" value={data.documents.length} icon="file" to="/mes-documents" />
          </div>
          <div className="grid gap-5 xl:grid-cols-2">
            <Card>
              <CardHeader title="Consignes de votre équipe" icon="info" actions={<ButtonLink to="/mon-dossier" size="sm" variant="ghost" iconRight="arrowRight">Mon dossier</ButtonLink>} />
              {data.instructions.length === 0 ? (
                <p className="text-[13.5px] text-ink-muted">Aucune consigne partagée.</p>
              ) : (
                <ul className="ui-list">
                  {data.instructions.slice(0, 3).map((item) => (
                    <li key={item.id}>
                      <p className="font-semibold">{item.title}</p>
                      <p className="whitespace-pre-line text-[14px]">{item.content}</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card>
              <CardHeader title="Traitements" icon="pill" />
              {data.prescriptions.filter((item) => !item.stopped_at).length === 0 ? (
                <p className="text-[13.5px] text-ink-muted">Aucun traitement partagé en cours.</p>
              ) : (
                <ul className="ui-list">
                  {data.prescriptions
                    .filter((item) => !item.stopped_at)
                    .map((item) => (
                      <li key={item.id}>
                        <p className="font-semibold">{item.medication}</p>
                        <p className="text-[13.5px]">{[item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")}</p>
                        {item.instructions && <p className="text-[13px] text-ink-soft">{item.instructions}</p>}
                      </li>
                    ))}
                </ul>
              )}
            </Card>
          </div>
        </>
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

export function MyRecordPage() {
  const user = useUser();
  const record = useQuery(() => api.portal.record(), [], { enabled: Boolean(user.patient_id), tags: ["portal"] });
  const timeline = useQuery(() => api.portal.timeline(), [], { enabled: Boolean(user.patient_id), tags: ["portal"] });
  if (!user.patient_id) return <NotLinked />;
  const data = record.data;
  const ongoing = data?.pregnancies.find((item) => item.state === "ongoing");
  return (
    <div className="space-y-5">
      <PageHeader title="Mon dossier" description="Informations partagées par votre équipe soignante." />
      {record.error ? (
        <ErrorState error={record.error} onRetry={record.reload} />
      ) : !data ? (
        <Card>
          <Skeleton lines={6} />
        </Card>
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          <Card>
            <CardHeader title="Mes informations" icon="user" actions={<ProfileEditor profile={data.profile} />} />
            <DescriptionList
              items={[
                { label: "N° de dossier", value: data.profile.record_number },
                { label: "Structure", value: data.profile.structure_name },
                { label: "Date de naissance", value: formatDate(data.profile.birth_date) },
                { label: "Téléphone", value: data.profile.phone || "—" },
                { label: "Localité", value: data.profile.locality || "—" },
                { label: "Personne à prévenir", value: [data.profile.emergency_contact_name, data.profile.emergency_contact_phone].filter(Boolean).join(" · ") || "—" },
              ]}
            />
          </Card>
          <Card>
            <CardHeader title="Grossesse" icon="baby" />
            {ongoing ? (
              <p className="text-[15px]">
                <Badge tone="accent">En cours</Badge> {ongoing.estimated_due_date ? `Terme prévu le ${formatDateLong(ongoing.estimated_due_date)}` : "Terme non renseigné"}
              </p>
            ) : (
              <p className="text-[13.5px] text-ink-muted">Aucune grossesse en cours enregistrée.</p>
            )}
            {data.pregnancies.filter((item) => item.state === "ended").length > 0 && (
              <p className="mt-2 text-[13px] text-ink-muted">{data.pregnancies.filter((item) => item.state === "ended").length} grossesse(s) précédente(s) enregistrée(s).</p>
            )}
          </Card>
          <Card className="xl:col-span-2">
            <CardHeader title="Mes consultations" subtitle="Seules les consultations que votre soignant a choisi de partager apparaissent ici." icon="clipboard" />
            {data.consultations.length === 0 ? (
              <p className="text-[13.5px] text-ink-muted">Aucune consultation partagée.</p>
            ) : (
              <ul className="ui-list">
                {data.consultations.map((item) => (
                  <li key={item.id}>
                    <p className="font-semibold">
                      {CONSULTATION_KIND_LABELS[item.kind]} · {formatDateLong(item.occurred_at)}
                    </p>
                    <p className="text-[12.5px] text-ink-muted">{item.structure_name}</p>
                    {item.patient_summary && <p className="mt-1 whitespace-pre-line text-[14px]">{item.patient_summary}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Consignes" icon="info" />
            {data.instructions.length === 0 ? (
              <p className="text-[13.5px] text-ink-muted">Aucune consigne.</p>
            ) : (
              <ul className="ui-list">
                {data.instructions.map((item) => (
                  <li key={item.id}>
                    <p className="font-semibold">{item.title}</p>
                    <p className="whitespace-pre-line text-[14px]">{item.content}</p>
                    <p className="text-[12px] text-ink-muted">{formatDate(item.created_at)}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card>
            <CardHeader title="Prescriptions" icon="pill" />
            {data.prescriptions.length === 0 ? (
              <p className="text-[13.5px] text-ink-muted">Aucune prescription partagée.</p>
            ) : (
              <ul className="ui-list">
                {data.prescriptions.map((item) => (
                  <li key={item.id}>
                    <p className="font-semibold">
                      {item.medication} {item.stopped_at ? <Badge tone="muted">Arrêtée le {formatDate(item.stopped_at)}</Badge> : <Badge tone="success">En cours</Badge>}
                    </p>
                    <p className="text-[13.5px]">{[item.dosage, item.frequency, item.duration].filter(Boolean).join(" · ")}</p>
                    {item.instructions && <p className="text-[13px] text-ink-soft">{item.instructions}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="xl:col-span-2">
            <CardHeader title="Historique" icon="clock" />
            {timeline.error ? (
              <ErrorState error={timeline.error} onRetry={timeline.reload} />
            ) : !timeline.data ? (
              <Skeleton />
            ) : timeline.data.results.length === 0 ? (
              <p className="text-[13.5px] text-ink-muted">Aucun événement.</p>
            ) : (
              <ol className="ui-timeline">
                {timeline.data.results.map((event) => (
                  <li key={`${event.type}-${event.id}`}>
                    <p className="text-[14px]">
                      <span className="font-semibold">{TIMELINE_LABELS[event.type] ?? event.type}</span> · {event.title}
                    </p>
                    <p className="text-[12.5px] text-ink-muted">
                      {formatDateLong(event.occurred_at)} · {formatTime(event.occurred_at)}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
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
                  <p className="text-[12.5px] text-ink-muted">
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
      <PageHeader title="Mes messages" description="Signalez un symptôme, une mesure ou posez une question à votre équipe soignante." />
      <Notice tone="danger" icon="alert" title="Ce n'est pas un service d'urgence">
        En cas de saignement, de douleurs fortes, de fièvre ou de malaise, rendez-vous immédiatement au centre de santé ou appelez les secours.
      </Notice>
      <Card>
        <CardHeader title="Nouveau message" icon="message" />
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
        <CardHeader title="Messages envoyés" icon="list" />
        {reports.error ? (
          <ErrorState error={reports.error} onRetry={reports.reload} />
        ) : !reports.data ? (
          <Skeleton />
        ) : reports.data.length === 0 ? (
          <p className="text-[13.5px] text-ink-muted">Aucun message envoyé.</p>
        ) : (
          <ul className="ui-list">
            {reports.data.map((report) => (
              <li key={report.id}>
                <p className="text-[12.5px] font-semibold text-ink-muted">
                  {SELF_REPORT_LABELS[report.category]} · {formatRelative(report.created_at)}{" "}
                  {report.reviewed_at ? <Badge tone="success">Lu par l'équipe</Badge> : <Badge tone="neutral">Non lu</Badge>}
                </p>
                <p className="mt-1 whitespace-pre-line text-[14px]">{report.content}</p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-[12.5px] text-ink-muted">
        Pour un rendez-vous, utilisez la page <Link to="/rendez-vous" className="font-semibold text-brand-700 hover:underline">Rendez-vous</Link>.
      </p>
    </div>
  );
}
