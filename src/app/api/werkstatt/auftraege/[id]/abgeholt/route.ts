/**
 * POST /api/werkstatt/auftraege/[id]/abgeholt
 *
 * Die Solarwerkstatt meldet, dass sie den Auftrag übernommen hat.
 * Wiederholt aufrufbar (z. B. nach Neustart der Brücke).
 */
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE, werkstattSchluesselPruefen } from "@/lib/werkstatt/server";
import { wechselErlaubt } from "@/lib/werkstatt/regeln";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const nein = await werkstattSchluesselPruefen(req);
  if (nein) return nein;

  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Auftrag nicht gefunden" }, { status: 404 });

  const admin = createAdminClient();
  const { data: auftrag } = await admin.from("werkstatt_auftraege").select("id, status, abgeholt_am").eq("id", id).maybeSingle();
  if (!auftrag) return NextResponse.json({ error: "Auftrag nicht gefunden" }, { status: 404 });
  if (!wechselErlaubt(auftrag.status as string, "abgeholt")) {
    return NextResponse.json({ error: `Auftrag ist ${auftrag.status}` }, { status: 409 });
  }

  const jetzt = new Date().toISOString();
  const { error } = await admin
    .from("werkstatt_auftraege")
    .update({ status: "abgeholt", abgeholt_am: auftrag.abgeholt_am ?? jetzt, updated_at: jetzt })
    .eq("id", id)
    .in("status", ["neu", "abgeholt"]);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, status: "abgeholt" });
}
