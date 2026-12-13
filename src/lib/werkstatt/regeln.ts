/**
 * Solarwerkstatt-Aufträge: reine Regeln ohne Datenbank (testbar mit node --test).
 *
 * Wird von den API-Routen unter /api/werkstatt/* und /api/leads/[id]/werkstatt
 * benutzt. Keine "@/"-Imports hier, damit die Tests die Datei direkt laden können.
 */
import { createHash, randomBytes, timingSafeEqual } from "crypto";
import { z } from "zod";

export const ARTEN = ["belegung", "bericht", "studie"] as const;
export type Art = (typeof ARTEN)[number];

export const OFFENE_STATUS = ["neu", "abgeholt"] as const;
export const MAX_OFFENE_AUFTRAEGE = 20;

export const MAX_DATEIEN = 6;
export const MAX_DATEI_BYTES = 25 * 1024 * 1024; // 25 MB je Datei
export const SCHLUESSEL_PRAEFIX = "werkstatt_";

// ── Schlüssel ────────────────────────────────────────────────────────────────

/** Neuer Schlüssel: Präfix + 32 Zufallsbytes base64url (43 Zeichen). */
export function neuerSchluessel(): string {
  return SCHLUESSEL_PRAEFIX + randomBytes(32).toString("base64url");
}

export function schluesselHash(schluessel: string): string {
  return createHash("sha256").update(schluessel, "utf8").digest("hex");
}

/** Formal gültig? Prüft nur die Form, nicht ob er bekannt ist. */
export function schluesselFormOk(s: unknown): s is string {
  return typeof s === "string" && /^werkstatt_[A-Za-z0-9_-]{43}$/.test(s);
}

/** Vergleicht zwei Hex-Hashes in konstanter Zeit. */
export function hashGleich(a: string, b: string): boolean {
  const ba = Buffer.from(a, "hex");
  const bb = Buffer.from(b, "hex");
  return ba.length === 32 && bb.length === 32 && timingSafeEqual(ba, bb);
}

// ── Bestellung (aus SolarLead) ───────────────────────────────────────────────

export const bestellungSchema = z
  .object({
    art: z.enum(ARTEN),
    verbrauch_kwh_jahr: z.number().positive().max(1e9).nullable().optional(),
    strompreis_ct: z.number().positive().max(200).nullable().optional(),
  })
  .strict();

// ── Ergebnis (aus dem Dorf) ──────────────────────────────────────────────────

const zahl = z.number().finite().nonnegative().max(1e10);

export const ergebnisSchema = z.discriminatedUnion("status", [
  z
    .object({
      status: z.literal("fertig"),
      ergebnis: z
        .object({
          kwp: zahl,
          module: z.number().int().nonnegative().max(1e6),
          ertrag_kwh: zahl,
          spezifisch_kwh_kwp: zahl.optional(),
          modul: z.string().max(120).optional(),
          neigung_grad: z.number().min(0).max(90).optional(),
          ausrichtung: z.string().max(60).optional(),
          verbrauch_kwh_jahr: zahl.optional(),
          verbrauch_quelle: z.enum(["eigene_werte", "branchenwert"]).optional(),
          strompreis_ct: zahl.optional(),
          eigenverbrauch_prozent: z.number().min(0).max(100).optional(),
          hinweis: z.string().max(1000).optional(),
          geprueft_am: z.string().max(40),
        })
        .strict(),
    })
    .strict(),
  z
    .object({
      status: z.literal("nicht_machbar"),
      grund: z.string().min(3).max(500),
    })
    .strict(),
]);
export type ErgebnisMeldung = z.infer<typeof ergebnisSchema>;

// ── Statuswechsel ────────────────────────────────────────────────────────────

const ERLAUBT: Record<string, string[]> = {
  neu: ["abgeholt", "zurueckgezogen"],
  abgeholt: ["abgeholt", "fertig", "nicht_machbar"],
  fertig: [],
  nicht_machbar: [],
  zurueckgezogen: [],
};

export function wechselErlaubt(von: string, nach: string): boolean {
  return (ERLAUBT[von] ?? []).includes(nach);
}

// ── Dateien ──────────────────────────────────────────────────────────────────

export type DateiTyp = "pdf" | "png" | "jpg";

/** Erkennt PDF/PNG/JPEG an den ersten Bytes; alles andere wird abgelehnt. */
export function dateiTyp(kopf: Uint8Array): DateiTyp | null {
  if (kopf.length >= 5 && kopf[0] === 0x25 && kopf[1] === 0x50 && kopf[2] === 0x44 && kopf[3] === 0x46 && kopf[4] === 0x2d) return "pdf";
  if (kopf.length >= 8 && kopf[0] === 0x89 && kopf[1] === 0x50 && kopf[2] === 0x4e && kopf[3] === 0x47 && kopf[4] === 0x0d && kopf[5] === 0x0a && kopf[6] === 0x1a && kopf[7] === 0x0a) return "png";
  if (kopf.length >= 3 && kopf[0] === 0xff && kopf[1] === 0xd8 && kopf[2] === 0xff) return "jpg";
  return null;
}

/**
 * Sicherer Dateiname für die Festplatte: nur Buchstaben, Ziffern, - und _,
 * höchstens 60 Zeichen, Endung aus dem erkannten Typ (nie aus dem Upload).
 */
export function sichererName(original: string, typ: DateiTyp): string {
  const ohneEndung = original.replace(/\.[A-Za-z0-9]{1,5}$/, "");
  const basis = ohneEndung
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${basis || "datei"}.${typ}`;
}

/** Dateiname aus einer Anfrage ist nur gültig, wenn er genau so aussieht wie von sichererName erzeugt. */
export function nameGueltig(name: unknown): name is string {
  return typeof name === "string" && /^[A-Za-z0-9_-]{1,60}\.(pdf|png|jpg)$/.test(name);
}

export function auftragsNummer(nr: number): string {
  return "SL-" + String(nr).padStart(4, "0");
}

// ── Was an die Werkstatt geht ────────────────────────────────────────────────

export const MAX_KONTAKTE = 3;

/** Rang der Kontakte: Geschäftsführung zuerst. Kleiner = wichtiger. */
const SENIORITY_RANG: Record<string, number> = {
  owner: 0, founder: 0, c_suite: 1, partner: 2, vp: 3, head: 4, director: 4, manager: 5, senior: 6, entry: 7, intern: 8,
};
const CHEF_TITEL = /(gesch(ä|ae)ftsf(ü|ue)hr|inhaber|eigent(ü|ue)mer|ceo|vorstand|managing director|owner|founder|gr(ü|ue)nder)/i;

export interface KontaktRoh {
  name?: string | null;
  title?: string | null;
  seniority?: string | null;
  is_primary?: boolean | null;
}
export interface KontaktWerkstatt {
  name: string;
  rolle: string | null;
}

const kurz = (v: unknown, n: number): string =>
  typeof v === "string" ? v.replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "";

/**
 * Höchstens drei Kontakte, nur Name und Rolle (nie E-Mail, Telefon, LinkedIn).
 * Reihenfolge: als Hauptkontakt markiert, dann Geschäftsführung, dann nach Seniorität.
 */
export function kontakteAuswaehlen(roh: KontaktRoh[] | null | undefined): KontaktWerkstatt[] {
  const rang = (k: KontaktRoh) =>
    (k.is_primary ? 0 : 100) +
    (CHEF_TITEL.test(k.title ?? "") ? 0 : 10) +
    (SENIORITY_RANG[String(k.seniority ?? "").toLowerCase()] ?? 9);
  const gesehen = new Set<string>();
  return (roh ?? [])
    .map((k, i) => ({ k, i, name: kurz(k.name, 80) }))
    .filter((x) => x.name.length >= 2)
    .sort((a, b) => rang(a.k) - rang(b.k) || a.i - b.i)
    .filter((x) => {
      const s = x.name.toLowerCase();
      if (gesehen.has(s)) return false;
      gesehen.add(s);
      return true;
    })
    .slice(0, MAX_KONTAKTE)
    .map((x) => ({ name: x.name, rolle: kurz(x.k.title, 80) || null }));
}

/** Website ohne Protokoll und Pfad, nur der Rechnername; sonst null. */
export function websiteKurz(v: unknown): string | null {
  const s = kurz(v, 200);
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : "https://" + s);
    const h = u.hostname.replace(/^www\./, "").toLowerCase();
    return /^[a-z0-9.-]+\.[a-z]{2,}$/.test(h) ? h : null;
  } catch {
    return null;
  }
}

export interface AuftragRoh { id: string; nr: number; lead_id: string; art: string; status: string; angefordert_am: string; verbrauch_kwh_jahr: number | null; strompreis_ct: number | null }
export interface LeadRoh {
  company_name?: string | null; website?: string | null; address?: string | null; postal_code?: string | null; city?: string | null;
  country?: string | null; latitude?: number | null; longitude?: number | null; category?: string | null; employee_count?: number | null;
}
export interface GoogleRoh {
  max_array_panels_count?: number | null; max_array_area_m2?: number | null; annual_energy_kwh?: number | null;
  sunshine_hours?: number | null; panel_capacity_watts?: number | null;
}

/** Ein Auftrag so, wie die Werkstatt ihn bekommt. */
export function auftragFuerWerkstatt(a: AuftragRoh, l: LeadRoh, g: GoogleRoh | null | undefined, kontakte: KontaktRoh[] | null | undefined) {
  return {
    id: a.id,
    nummer: auftragsNummer(a.nr),
    art: a.art,
    status: a.status,
    angefordert_am: a.angefordert_am,
    firma: kurz(l.company_name, 120) || null,
    website: websiteKurz(l.website),
    kontakte: kontakteAuswaehlen(kontakte),
    ort: { adresse: l.address, plz: l.postal_code, stadt: l.city, land: l.country, lat: l.latitude, lon: l.longitude },
    branche: l.category,
    mitarbeitende: l.employee_count ?? null,
    eigene_werte: { verbrauch_kwh_jahr: a.verbrauch_kwh_jahr ?? null, strompreis_ct: a.strompreis_ct ?? null },
    google: g
      ? {
          module: g.max_array_panels_count ?? null,
          flaeche_m2: g.max_array_area_m2 ?? null,
          ertrag_kwh: g.annual_energy_kwh ?? null,
          sonnenstunden: g.sunshine_hours ?? null,
          modul_watt: g.panel_capacity_watts ?? null,
        }
      : null,
  };
}
