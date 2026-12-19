/** Connexion (tous profils) et inscription d'une patiente (`POST /auth/register/`). */
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../../api/endpoints";
import { useAction } from "../../api/hooks";
import { useAuth } from "../../auth/AuthContext";
import { Icon } from "../../components/Icon";
import { Button, FormError, Notice, TextField } from "../../components/ui";
import { textOf } from "../../lib/format";

function AuthLayout({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <section className="relative hidden overflow-hidden bg-brand-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          className="pointer-events-none absolute -top-32 -right-32 h-[420px] w-[420px] rounded-full opacity-30 blur-3xl"
          style={{ background: "radial-gradient(circle, var(--color-accent-500), transparent 65%)" }}
        />
        <div
          className="pointer-events-none absolute -bottom-40 -left-24 h-[460px] w-[460px] rounded-full opacity-35 blur-3xl"
          style={{ background: "radial-gradient(circle, var(--color-brand-500), transparent 65%)" }}
        />
        <div className="relative flex items-center gap-3">
          <span className="app-brand-mark">G</span>
          <span className="text-md font-bold tracking-wide">GYFFAWO</span>
        </div>
        <div className="relative max-w-md">{aside}</div>
        <p className="relative text-sm text-white/50">
          Plateforme de santé gynécologique : téléassistance, téléexpertise et suivi des patientes.
        </p>
      </section>
      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-[420px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="app-brand-mark">G</span>
            <span className="text-md font-bold tracking-wide">GYFFAWO</span>
          </div>
          {children}
        </div>
      </section>
    </main>
  );
}

export function LoginPage() {
  const { login, notice, clearNotice } = useAuth();
  const navigate = useNavigate();
  const action = useAction(async (email: string, password: string) => {
    await login(email, password);
    navigate("/", { replace: true });
  });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearNotice();
    const data = new FormData(event.currentTarget);
    void action.run(textOf(data.get("email")), String(data.get("password") ?? ""));
  };

  return (
    <AuthLayout
      aside={
        <>
          <p className="mb-4 text-xs font-semibold tracking-[0.12em] text-brand-200 uppercase">Santé maternelle et gynécologique</p>
          <h1 className="text-3xl leading-tight font-semibold tracking-[-0.02em] text-white">
            Le bon avis,
            <br />
            au bon moment.
          </h1>
          <p className="mt-5 text-md leading-relaxed text-white/70">
            Un dossier partagé entre sages-femmes, infirmier·ères et gynécologues, même là où les spécialistes sont loin.
          </p>
          <ul className="mt-8 space-y-3 text-base text-white/80">
            {["Dossier de suivi sécurisé et tracé", "Avis spécialisés à distance", "Utilisable avec une connexion instable"].map((item) => (
              <li key={item} className="flex items-center gap-3">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/10">
                  <Icon name="check" size={14} />
                </span>
                {item}
              </li>
            ))}
          </ul>
        </>
      }
    >
      <h2 className="text-2xl font-semibold tracking-[-0.02em]">Connexion</h2>
      <p className="mt-1.5 text-base text-ink-muted">Accédez à votre espace GYFFAWO.</p>
      {notice && (
        <div className="mt-5">
          <Notice tone="info">{notice}</Notice>
        </div>
      )}
      <form className="mt-7 space-y-4" onSubmit={submit} noValidate={false}>
        <TextField label="Adresse e-mail" name="email" type="email" autoComplete="username" required placeholder="nom@structure.sn" />
        <TextField label="Mot de passe" name="password" type="password" autoComplete="current-password" required />
        <FormError message={action.error} />
        <Button type="submit" variant="primary" loading={action.busy} className="w-full" iconRight="arrowRight">
          Se connecter
        </Button>
      </form>
      <p className="mt-4 flex items-center gap-2 text-sm text-ink-muted">
        <Icon name="shield" size={14} /> Après 5 échecs, le compte est verrouillé 15 minutes.
      </p>
      <div className="mt-8 rounded-[14px] border border-accent-100 bg-accent-50/60 p-4">
        <p className="text-xs font-semibold tracking-wide text-accent-700 uppercase">Espace patiente</p>
        <p className="mt-1 text-base text-ink-soft">Vous êtes suivie dans une structure partenaire ?</p>
        <Link to="/inscription" className="mt-2 inline-flex items-center gap-1.5 text-base font-semibold text-accent-700 hover:underline">
          Créer mon compte patiente <Icon name="arrowRight" size={15} />
        </Link>
      </div>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const [done, setDone] = useState(false);
  const action = useAction(api.auth.register, { onSuccess: () => setDone(true) });

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const phone = textOf(data.get("phone"));
    void action.run({
      email: textOf(data.get("email")),
      password,
      first_name: textOf(data.get("first_name")),
      last_name: textOf(data.get("last_name")),
      ...(phone ? { phone } : {}),
    });
  };

  return (
    <AuthLayout
      aside={
        <>
          <p className="mb-4 text-xs font-semibold tracking-[0.12em] text-accent-100 uppercase">Espace patiente</p>
          <h1 className="text-3xl leading-tight font-semibold tracking-[-0.02em] text-white">Votre suivi, à portée de main.</h1>
          <p className="mt-5 text-md leading-relaxed text-white/70">
            Retrouvez les informations que votre équipe soignante partage avec vous : consignes, prescriptions, documents et
            rendez-vous.
          </p>
          <Notice tone="neutral" icon="key">
            <span className="text-white/80">
              Après l'inscription, votre structure de santé vous remettra un code de liaison pour accéder à votre dossier.
            </span>
          </Notice>
        </>
      }
    >
      {done ? (
        <div className="text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success-50 text-success-600">
            <Icon name="check" size={26} />
          </span>
          <h2 className="mt-5 text-2xl font-semibold tracking-[-0.02em]">Votre compte est créé</h2>
          <p className="mt-2 text-base text-ink-muted">
            Connectez-vous, puis saisissez le code de liaison remis par votre sage-femme ou votre infirmier·ère pour accéder à votre
            dossier.
          </p>
          <Link to="/connexion" className="ui-btn ui-btn-primary mt-6 w-full">
            Aller à la connexion
          </Link>
        </div>
      ) : (
        <>
          <Link to="/connexion" className="ui-back-link">
            <Icon name="arrowLeft" size={15} /> Connexion
          </Link>
          <h2 className="text-2xl font-semibold tracking-[-0.02em]">Créer mon compte patiente</h2>
          <p className="mt-1.5 text-base text-ink-muted">Les comptes des professionnels sont créés par leur administrateur.</p>
          <RegisterForm onSubmit={submit} busy={action.busy} error={action.error} fieldErrors={action.fieldErrors} />
        </>
      )}
    </AuthLayout>
  );
}

function RegisterForm({
  onSubmit,
  busy,
  error,
  fieldErrors,
}: {
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  busy: boolean;
  error: string;
  fieldErrors: Record<string, string[]>;
}) {
  const [mismatch, setMismatch] = useState(false);
  return (
    <form
      className="mt-6 space-y-4"
      onSubmit={(event) => {
        const data = new FormData(event.currentTarget);
        const differs = data.get("password") !== data.get("password_confirm");
        setMismatch(differs);
        if (differs) {
          event.preventDefault();
          return;
        }
        onSubmit(event);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label="Prénom" name="first_name" required maxLength={100} autoComplete="given-name" error={fieldErrors.first_name} />
        <TextField label="Nom" name="last_name" required maxLength={100} autoComplete="family-name" error={fieldErrors.last_name} />
      </div>
      <TextField label="Adresse e-mail" name="email" type="email" required autoComplete="email" error={fieldErrors.email} />
      <TextField label="Téléphone" name="phone" type="tel" maxLength={30} autoComplete="tel" optional error={fieldErrors.phone} />
      <TextField
        label="Mot de passe"
        name="password"
        type="password"
        required
        minLength={10}
        autoComplete="new-password"
        hint="10 caractères minimum, évitez un mot de passe courant."
        error={fieldErrors.password}
      />
      <TextField
        label="Confirmer le mot de passe"
        name="password_confirm"
        type="password"
        required
        autoComplete="new-password"
        error={mismatch ? ["Les mots de passe ne correspondent pas."] : undefined}
      />
      <FormError message={error} />
      <Button type="submit" variant="primary" loading={busy} className="w-full">
        Créer mon compte
      </Button>
    </form>
  );
}
