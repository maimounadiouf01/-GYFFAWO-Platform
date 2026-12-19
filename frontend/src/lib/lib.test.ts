import { describe, expect, it } from "vitest";
import { buildQuery, parseError } from "../api/client";
import type { User } from "../api/types";
import { ageFrom, dayKey, fromDateTimeLocal, gestationalAge, lmpFromDueDate, numberOrNull, toDateTimeLocal } from "./format";
import { describeAuditAction } from "./labels";
import { isUuid, newId } from "./id";
import { assignableRoles, canReadRecords, canSeeStats, canUseAppointments, canWriteRecords, requiresStructure } from "./roles";

const response = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("dates", () => {
  it("datetime-local reste en heure locale (pas de décalage UTC)", () => {
    const local = new Date(2026, 2, 5, 9, 7);
    expect(toDateTimeLocal(local)).toBe("2026-03-05T09:07");
    expect(new Date(fromDateTimeLocal("2026-03-05T09:07")!).getTime()).toBe(local.getTime());
    expect(fromDateTimeLocal("")).toBeNull();
  });

  it("dayKey complète mois et jour par des zéros", () => {
    expect(dayKey(new Date(2026, 0, 3, 23, 30))).toBe("2026-01-03");
  });

  it("âge gestationnel indicatif", () => {
    expect(gestationalAge("2026-01-01", new Date(2026, 1, 12))).toEqual({ weeks: 6, days: 0 });
    expect(gestationalAge(null)).toBeNull();
    expect(gestationalAge("2020-01-01", new Date(2026, 0, 1))).toBeNull();
  });

  it("âge en années révolues", () => {
    const today = new Date();
    const birth = `${today.getFullYear() - 30}-01-01`;
    expect(ageFrom(birth)).toBe(30);
    const tomorrow = new Date(today.getFullYear() - 30, today.getMonth(), today.getDate() + 1);
    const pad = (n: number) => String(n).padStart(2, "0");
    expect(ageFrom(`${tomorrow.getFullYear()}-${pad(tomorrow.getMonth() + 1)}-${pad(tomorrow.getDate())}`)).toBe(29);
    expect(ageFrom(null)).toBeNull();
  });

  it("nombres saisis avec virgule", () => {
    expect(numberOrNull("37,5")).toBe(37.5);
    expect(numberOrNull("")).toBeNull();
    expect(numberOrNull("abc")).toBeNull();
  });
});

describe("identifiants et requêtes", () => {
  it("génère des UUID v4 valides et uniques", () => {
    const ids = new Set(Array.from({ length: 50 }, newId));
    expect(ids.size).toBe(50);
    ids.forEach((id) => expect(isUuid(id)).toBe(true));
    expect(isUuid("pas-un-uuid")).toBe(false);
  });

  it("ignore les paramètres vides", () => {
    expect(buildQuery({ search: "awa diop", page: 2, status: "", x: undefined })).toBe("?search=awa+diop&page=2");
    expect(buildQuery({})).toBe("");
  });
});

describe("erreurs API", () => {
  it("résume les erreurs de champ en français", async () => {
    const error = await parseError(response(400, { code: "validation_error", detail: "Données invalides.", errors: { record_number: ["Déjà utilisé."] } }));
    expect(error.status).toBe(400);
    expect(error.message).toBe("N° de dossier : Déjà utilisé.");
    expect(error.fieldErrors.record_number).toEqual(["Déjà utilisé."]);
  });

  it("message dédié au conflit de version", async () => {
    const error = await parseError(response(409, { code: "conflict", detail: "Version obsolète.", current: { version: 4 } }));
    expect(error.code).toBe("conflict");
    expect(error.message).toMatch(/modifiées entre-temps/);
  });

  it("le détail serveur prime pour les refus métier", async () => {
    const error = await parseError(response(423, { code: "locked", detail: "Seul un brouillon est modifiable." }));
    expect(error.message).toBe("Seul un brouillon est modifiable.");
  });

  it("délai d'attente en cas de limitation", async () => {
    const error = await parseError(response(429, { code: "throttled", retry_after: 41.2 }));
    expect(error.message).toBe("Trop de tentatives. Réessayez dans 42 secondes.");
  });

  it("réponse non JSON", async () => {
    const error = await parseError(new Response("<html>", { status: 502 }));
    expect(error.message).toBe("Service momentanément indisponible.");
  });
});

describe("matrice des rôles (alignée sur accounts/roles.py et patients/policies.py)", () => {
  const user = (role: User["role"]): User => ({ id: "u", email: "", first_name: "", last_name: "", phone: "", role, structure_id: "s", structure_name: "S", patient_id: null });

  it("lecture et écriture du dossier", () => {
    expect(canReadRecords("sage_femme") && canReadRecords("infirmier") && canReadRecords("gynecologue") && canReadRecords("super_admin")).toBe(true);
    expect(canReadRecords("admin")).toBe(false);
    expect(canReadRecords("patiente")).toBe(false);
    expect(canWriteRecords("sage_femme") && canWriteRecords("infirmier")).toBe(true);
    expect(canWriteRecords("gynecologue") || canWriteRecords("super_admin") || canWriteRecords("admin")).toBe(false);
  });

  it("rendez-vous et statistiques", () => {
    expect(canUseAppointments("patiente") && canUseAppointments("sage_femme")).toBe(true);
    expect(canUseAppointments("gynecologue") || canUseAppointments("admin")).toBe(false);
    expect(canSeeStats("admin") && canSeeStats("super_admin") && canSeeStats("infirmier")).toBe(true);
    expect(canSeeStats("patiente")).toBe(false);
  });

  it("rôles attribuables", () => {
    expect(assignableRoles(user("admin"))).toEqual(["sage_femme", "infirmier", "gynecologue"]);
    expect(assignableRoles(user("super_admin"))).not.toContain("super_admin");
    expect(assignableRoles(user("sage_femme"))).toEqual([]);
    expect(requiresStructure("admin") && requiresStructure("sage_femme")).toBe(true);
    expect(requiresStructure("gynecologue") || requiresStructure("patiente")).toBe(false);
  });
});

describe("suivi de grossesse et audit", () => {
  it("déduit la DDR du terme (terme − 280 jours) et l'âge gestationnel", () => {
    expect(lmpFromDueDate("2026-10-08")).toBe("2026-01-01");
    expect(lmpFromDueDate(null)).toBeNull();
    expect(gestationalAge(lmpFromDueDate("2026-10-08"), new Date(2026, 2, 12))).toEqual({ weeks: 10, days: 0 });
  });

  it("rend les actions d'audit lisibles sans perdre les inconnues", () => {
    expect(describeAuditAction("teleexpertise_request.accept")).toBe("Téléexpertise · prise en charge");
    expect(describeAuditAction("patient.link_code.issue")).toBe("Dossier patiente · code de liaison généré");
    expect(describeAuditAction("auth.login")).toBe("Authentification · connexion");
    expect(describeAuditAction("inconnu.truc")).toBe("inconnu · truc");
  });
});
