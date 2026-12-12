/**
 * GET /api/werkstatt/auftraege
 *
 * Die Solarwerkstatt im GreenScout-Dorf holt offene Aufträge ab (alle paar
 * Minuten, nur solange der PC läuft). Authentifizierung über `x-werkstatt-key`.
 *
 * Datensparsam: Es gehen nur Ort, Koordinaten, Branche, Größe und die
 * Google-Solar-Zahlen raus — kein Firmenname, keine Kontakte, keine E-Mail,
 * kein Telefon, keine Website, kein LinkedIn.
 */
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { werkstattSchluesselPruefen } from "@/lib/werkstatt/server";
import { MAX_OFFENE_AUFTRAEGE, OFFENE_STATUS, auftragsNummer } from "@/lib/werkstatt/regeln";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const nein = await werkstattSchluesselPruefen(req);
  if (nein) return nein;

  const admin = createAdminClient();
  const { data: auftraege, error } = await admin
    .from("werkstatt_auftraege")
    .select("id, nr, lead_id, art, status, verbrauch_kwh_jahr, strompreis_ct, angefordert_am")
    .in("status", [...OFFENE_STATUS])
    .order("angefordert_am", { ascending: true })
    .limit(MAX_OFFENE_AUFTRAEGE);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!auftraege || auftraege.length === 0) return NextResponse.json({ auftraege: [] });

  const leadIds = auftraege.map((a) => a.lead_id as string);
  const [{ data: leads }, { data: bewertungen }] = await Promise.all([
    admin
      .from("solar_lead_mass")
      .select("id, address, postal_code, city, country, latitude, longitude, category, employee_count")
      .in("id", leadIds),
    admin
      .from("solar_assessments")
      .select("lead_id, max_array_panels_count, max_array_area_m2, annual_energy_kwh, sunshine_hours, panel_capacity_watts, created_at")
      .in("lead_id", leadIds)
      .order("created_at", { ascending: false }),
  ]);

  const leadNach = new Map((leads ?? []).map((l) => [l.id as string, l]));
  const googleNach = new Map<string, Record<string, unknown>>();
  for (const b of bewertungen ?? []) {
    if (!googleNach.has(b.lead_id as string)) googleNach.set(b.lead_id as string, b);
  }

  const antwort = auftraege
    .filter((a) => leadNach.has(a.lead_id as string))
    .map((a) => {
      const l = leadNach.get(a.lead_id as string)!;
      const g = googleNach.get(a.lead_id as string);
      return {
        id: a.id,
        nummer: auftragsNummer(a.nr as number),
        art: a.art,
        status: a.status,
        angefordert_am: a.angefordert_am,
        ort: {
          adresse: l.address,
          plz: l.postal_code,
          stadt: l.city,
          land: l.country,
          lat: l.latitude,
          lon: l.longitude,
        },
        branche: l.category,
        mitarbeitende: l.employee_count ?? null,
        eigene_werte: {
          verbrauch_kwh_jahr: a.verbrauch_kwh_jahr ?? null,
          strompreis_ct: a.strompreis_ct ?? null,
        },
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
    });

  return NextResponse.json({ auftraege: antwort });
}
