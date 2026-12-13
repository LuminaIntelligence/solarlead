/**
 * Lädt Aufträge mit Lead, Google-Zahlen und Kontakten für die Solarwerkstatt.
 * Geteilt von GET /api/werkstatt/auftraege und GET /api/werkstatt/auftraege/[id].
 *
 * Seit 13.12.2026 (GreenScout-Dorf #204) gehen auch Firmenname, Website und bis zu drei
 * Kontakte mit, aber nur Name und Rolle: keine E-Mail, kein Telefon, kein LinkedIn.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { auftragFuerWerkstatt, type AuftragRoh, type GoogleRoh, type KontaktRoh, type LeadRoh } from "./regeln";

export async function fuerWerkstatt(admin: SupabaseClient, auftraege: AuftragRoh[]) {
  if (auftraege.length === 0) return [];
  const leadIds = [...new Set(auftraege.map((a) => a.lead_id))];
  const [{ data: leads, error: e1 }, { data: bewertungen, error: e2 }, { data: kontakte, error: e3 }] = await Promise.all([
    admin
      .from("solar_lead_mass")
      .select("id, company_name, website, address, postal_code, city, country, latitude, longitude, category, employee_count")
      .in("id", leadIds),
    admin
      .from("solar_assessments")
      .select("lead_id, max_array_panels_count, max_array_area_m2, annual_energy_kwh, sunshine_hours, panel_capacity_watts, created_at")
      .in("lead_id", leadIds)
      .order("created_at", { ascending: false }),
    admin.from("lead_contacts").select("lead_id, name, title, seniority, is_primary").in("lead_id", leadIds),
  ]);
  const fehler = e1 || e2 || e3;
  if (fehler) throw new Error(fehler.message);

  const leadNach = new Map((leads ?? []).map((l) => [l.id as string, l as LeadRoh]));
  const googleNach = new Map<string, GoogleRoh>();
  for (const b of bewertungen ?? []) if (!googleNach.has(b.lead_id as string)) googleNach.set(b.lead_id as string, b as GoogleRoh);
  const kontakteNach = new Map<string, KontaktRoh[]>();
  for (const k of kontakte ?? []) {
    const liste = kontakteNach.get(k.lead_id as string) ?? [];
    liste.push(k as KontaktRoh);
    kontakteNach.set(k.lead_id as string, liste);
  }

  return auftraege
    .filter((a) => leadNach.has(a.lead_id))
    .map((a) => auftragFuerWerkstatt(a, leadNach.get(a.lead_id)!, googleNach.get(a.lead_id), kontakteNach.get(a.lead_id)));
}
