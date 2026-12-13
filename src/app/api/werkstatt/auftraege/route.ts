/**
 * GET /api/werkstatt/auftraege
 *
 * Die Solarwerkstatt im GreenScout-Dorf holt offene Aufträge ab (alle paar
 * Minuten, nur solange der PC läuft). Authentifizierung über `x-werkstatt-key`.
 *
 * Es gehen Ort, Koordinaten, Branche, Größe, Google-Solar-Zahlen, Firmenname,
 * Website und bis zu drei Kontakte mit Name und Rolle raus (seit Dorf #204).
 * Keine E-Mail, kein Telefon, kein LinkedIn, keine Notizen.
 */
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { werkstattSchluesselPruefen } from "@/lib/werkstatt/server";
import { fuerWerkstatt } from "@/lib/werkstatt/auftraege";
import { MAX_OFFENE_AUFTRAEGE, OFFENE_STATUS, type AuftragRoh } from "@/lib/werkstatt/regeln";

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
  try {
    return NextResponse.json({ auftraege: await fuerWerkstatt(admin, (auftraege ?? []) as AuftragRoh[]) });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
