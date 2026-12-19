/** Mon compte : coordonnées (`PATCH /auth/me/`) et mot de passe (`POST /auth/password/change/`). */
import { useState, type FormEvent } from "react";
import { api } from "../../api/endpoints";
import { useAction } from "../../api/hooks";
import { useAuth, useUser } from "../../auth/AuthContext";
import { Button, Card, CardHeader, DescriptionList, FormActions, FormError, FormGrid, Notice, PageHeader, TextField, useToast } from "../../components/ui";
import { ROLE_LABELS } from "../../lib/labels";

export function ProfilePage() {
  const user = useUser();
  const { setUser, logout } = useAuth();
  const toast = useToast();
  const [mismatch, setMismatch] = useState("");

  const save = useAction((changes: { first_name: string; last_name: string; phone: string }) => api.auth.updateMe(changes), {
    onSuccess: (updated) => {
      setUser(updated);
      toast("Coordonnées mises à jour.", "success");
    },
  });
  const password = useAction((current: string, next: string) => api.auth.changePassword(current, next), {
    onSuccess: () => void logout("Mot de passe modifié. Reconnectez-vous avec le nouveau mot de passe."),
  });

  function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void save.run({
      first_name: String(data.get("first_name") ?? "").trim(),
      last_name: String(data.get("last_name") ?? "").trim(),
      phone: String(data.get("phone") ?? "").trim(),
    });
  }

  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next = String(data.get("new_password") ?? "");
    if (next !== String(data.get("confirm") ?? "")) {
      setMismatch("Les deux mots de passe ne correspondent pas.");
      return;
    }
    setMismatch("");
    void password.run(String(data.get("current_password") ?? ""), next);
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Mon compte" />
      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Identité et coordonnées" icon="user" />
          <DescriptionList
            items={[
              { label: "Adresse e-mail", value: user.email },
              { label: "Profil", value: ROLE_LABELS[user.role] },
              { label: "Structure", value: user.structure_name ?? "—" },
            ]}
          />
          <form onSubmit={submitProfile} noValidate className="mt-5 space-y-5">
            <FormGrid>
              <TextField label="Prénom" name="first_name" required defaultValue={user.first_name} error={save.fieldErrors.first_name} />
              <TextField label="Nom" name="last_name" required defaultValue={user.last_name} error={save.fieldErrors.last_name} />
              <TextField label="Téléphone" name="phone" type="tel" defaultValue={user.phone} error={save.fieldErrors.phone} optional />
            </FormGrid>
            <FormError message={save.error} />
            <FormActions>
              <Button type="submit" variant="primary" loading={save.busy}>
                Enregistrer
              </Button>
            </FormActions>
          </form>
        </Card>
        <Card>
          <CardHeader title="Mot de passe" icon="lock" />
          <Notice tone="info">Après le changement, toutes vos sessions sont fermées et vous devez vous reconnecter.</Notice>
          <form onSubmit={submitPassword} noValidate className="mt-5 space-y-5">
            <FormGrid cols={1}>
              <TextField label="Mot de passe actuel" name="current_password" type="password" autoComplete="current-password" required error={password.fieldErrors.current_password} />
              <TextField label="Nouveau mot de passe" name="new_password" type="password" autoComplete="new-password" required minLength={10} hint="10 caractères minimum, évitez les mots de passe courants." error={password.fieldErrors.new_password} />
              <TextField label="Confirmer le nouveau mot de passe" name="confirm" type="password" autoComplete="new-password" required error={mismatch || undefined} />
            </FormGrid>
            <FormError message={password.error} />
            <FormActions>
              <Button type="submit" variant="primary" loading={password.busy}>
                Changer le mot de passe
              </Button>
            </FormActions>
          </form>
        </Card>
      </div>
    </div>
  );
}
