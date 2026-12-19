/**
 * Résolution de noms à partir d'identifiants (patientes, structures), avec cache de session.
 * Certaines réponses de l'API ne contiennent qu'un UUID (alertes, rendez-vous, déclarations) :
 * le nom est lu via `GET /patients/{id}/`, qui applique la politique d'accès du serveur.
 */
import { useEffect, useState } from "react";
import { api } from "../../api/endpoints";
import type { Patient, Structure, UUID } from "../../api/types";
import { onSessionEnd } from "../../auth/AuthContext";

const patientCache = new Map<UUID, Promise<Patient | null>>();
let structuresPromise: Promise<Structure[]> | null = null;

onSessionEnd(() => {
  patientCache.clear();
  structuresPromise = null;
});

export function rememberPatient(patient: Patient) {
  patientCache.set(patient.id, Promise.resolve(patient));
}

function loadPatient(patientId: UUID): Promise<Patient | null> {
  let pending = patientCache.get(patientId);
  if (!pending) {
    pending = api.patients.get(patientId).catch(() => {
      patientCache.delete(patientId);
      return null;
    });
    patientCache.set(patientId, pending);
  }
  return pending;
}

/** Patientes (par id) accessibles à l'utilisateur ; `null` si hors périmètre. */
export function usePatients(ids: (UUID | null | undefined)[]): Record<UUID, Patient | null> {
  const [map, setMap] = useState<Record<UUID, Patient | null>>({});
  const key = Array.from(new Set(ids.filter(Boolean) as UUID[])).sort().join(",");
  useEffect(() => {
    if (!key) return;
    let active = true;
    const list = key.split(",");
    Promise.all(list.map((patientId) => loadPatient(patientId).then((patient) => [patientId, patient] as const))).then(
      (entries) => {
        if (active) setMap(Object.fromEntries(entries));
      },
    );
    return () => {
      active = false;
    };
  }, [key]);
  return map;
}

export function invalidateStructures() {
  structuresPromise = null;
}

async function loadAllStructures(): Promise<Structure[]> {
  const all: Structure[] = [];
  for (let page = 1; page <= 20; page += 1) {
    const result = await api.structures.list({ page, page_size: 100 });
    all.push(...result.results);
    if (!result.next) break;
  }
  return all.sort((a, b) => a.name.localeCompare(b.name, "fr"));
}

export function useStructures(): { structures: Structure[]; loading: boolean; error: string } {
  const [state, setState] = useState<{ structures: Structure[]; loading: boolean; error: string }>({
    structures: [],
    loading: true,
    error: "",
  });
  useEffect(() => {
    let active = true;
    if (!structuresPromise) {
      structuresPromise = loadAllStructures().catch((error) => {
        structuresPromise = null;
        throw error;
      });
    }
    structuresPromise.then(
      (structures) => active && setState({ structures, loading: false, error: "" }),
      (error: Error) => active && setState({ structures: [], loading: false, error: error.message }),
    );
    return () => {
      active = false;
    };
  }, []);
  return state;
}
