/**
 * GET /api/werkstatt/auftraege/[id]
 *
 * Ein einzelner offener Auftrag noch einmal, damit die Werkstatt die Angaben
 * eines schon abgeholten Auftrags auffrischen kann ("Angaben aus SolarLead neu holen").
 * Gleiche Felder und gleicher Schlüssel wie die Liste; nur offene Aufträge.
 */
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE, werkstattSchluesselPruefen } from "@/lib/werkstatt/server";
import { fuerWerkstatt } from "@/lib/werkstatt/auftraege";
import { OFFENE_STATUS, type AuftragRoh } from "@/lib/werkstatt/regeln";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const nein = await werkstattSchluesselPruefen(req);
  if (nein) return nein;

  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Auftrag nicht gefunden" }, { status: 404 });

  const admin = createAdminClient();
  const { data: auftrag, error } = await admin
    .from("werkstatt_auftraege")
    .select("id, nr, lead_id, art, status, verbrauch_kwh_jahr, strompreis_ct, angefordert_am")
    .eq("id", id)
    .in("status", [...OFFENE_STATUS])
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!auftrag) return NextResponse.json({ error: "Auftrag nicht gefunden oder nicht mehr offen" }, { status: 404 });
  try {
    const [a] = await fuerWerkstatt(admin, [auftrag as AuftragRoh]);
    if (!a) return NextResponse.json({ error: "Lead nicht gefunden" }, { status: 404 });
    return NextResponse.json({ auftrag: a });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
