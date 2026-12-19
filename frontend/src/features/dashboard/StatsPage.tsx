/** Statistiques d'activité agrégées (`GET /dashboard/stats/`), sorties des tableaux de bord. */
import { useUser } from "../../auth/AuthContext";
import { PageHeader } from "../../components/ui";
import { StatsPanel } from "./StatsPanel";

export function StatsPage() {
  const user = useUser();
  const superAdmin = user.role === "super_admin";
  return (
    <div>
      <PageHeader
        title="Statistiques d'activité"
        description={
          superAdmin
            ? "Activité agrégée de la plateforme, toutes structures ou par structure. Aucun contenu médical individuel."
            : `Activité agrégée de ${user.structure_name ?? "votre structure"} sur la période choisie. Aucun contenu médical individuel.`
        }
      />
      <StatsPanel allowStructureFilter={superAdmin} />
    </div>
  );
}
