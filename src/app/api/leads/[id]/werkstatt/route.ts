/**
 * Solarwerkstatt-Aufträge am Lead (Reiter Solar).
 *
 * GET    /api/leads/[id]/werkstatt   → letzte Aufträge dieses Leads
 * POST   /api/leads/[id]/werkstatt   → neuen Auftrag anlegen {art, verbrauch_kwh_jahr?, strompreis_ct?}
 * DELETE /api/leads/[id]/werkstatt   → offenen, noch nicht abgeholten Auftrag zurückziehen
 *
 * Vorerst nur für die Admin-Rolle (Entscheidung Sebastian 12.12.2026: "erst einmal ich").
 * Für Nicht-Admins antwortet GET mit 403; die Karte blendet sich dann aus.
 */
import { NextResponse } from "next/server";
import { requireAdmin, requireAdminAndOrigin } from "@/lib/auth/admin-gate";
import { UUID_RE } from "@/lib/werkstatt/server";
import { MAX_OFFENE_AUFTRAEGE, OFFENE_STATUS, auftragsNummer, bestellungSchema } from "@/lib/werkstatt/regeln";

const FELDER =
  "id, nr, art, status, verbrauch_kwh_jahr, strompreis_ct, angefordert_am, abgeholt_am, erledigt_am, ergebnis, dateien, grund";

function mitNummer<T extends { nr: number }>(a: T) {
  return { ...a, nummer: auftragsNummer(a.nr) };
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin();
  if (gate.error) return gate.error;
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Lead nicht gefunden" }, { status: 404 });

  const { data, error } = await gate.adminSupabase
    .from("werkstatt_auftraege")
    .select(FELDER)
    .eq("lead_id", id)
    .order("angefordert_am", { ascending: false })
    .limit(5);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ auftraege: (data ?? []).map((a) => mitNummer(a as { nr: number })) });
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminAndOrigin(req);
  if (gate.error) return gate.error;
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Lead nicht gefunden" }, { status: 404 });

  let bestellung;
  try {
    bestellung = bestellungSchema.parse(await req.json());
  } catch {
    return NextResponse.json({ error: "Ungültige Bestellung" }, { status: 400 });
  }

  const db = gate.adminSupabase;
  const { data: lead } = await db.from("solar_lead_mass").select("id, latitude, longitude, address, city").eq("id", id).maybeSingle();
  if (!lead) return NextResponse.json({ error: "Lead nicht gefunden" }, { status: 404 });
  if (!lead.address || !lead.city) {
    return NextResponse.json({ error: "Der Lead braucht eine Adresse mit Ort." }, { status: 400 });
  }

  const { count } = await db
    .from("werkstatt_auftraege")
    .select("id", { count: "exact", head: true })
    .in("status", [...OFFENE_STATUS]);
  if ((count ?? 0) >= MAX_OFFENE_AUFTRAEGE) {
    return NextResponse.json(
      { error: `Es warten schon ${count} Aufträge auf die Solarwerkstatt (höchstens ${MAX_OFFENE_AUFTRAEGE}).` },
      { status: 429 }
    );
  }

  const { data, error } = await db
    .from("werkstatt_auftraege")
    .insert({
      lead_id: id,
      art: bestellung.art,
      verbrauch_kwh_jahr: bestellung.verbrauch_kwh_jahr ?? null,
      strompreis_ct: bestellung.strompreis_ct ?? null,
      angefordert_von: gate.user.id,
    })
    .select(FELDER)
    .single();
  if (error) {
    // 23505 = eindeutiger Index: für diesen Lead ist schon ein Auftrag offen
    if (error.code === "23505") {
      return NextResponse.json({ error: "Für diesen Lead ist schon ein Auftrag offen." }, { status: 409 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ auftrag: mitNummer(data as { nr: number }) }, { status: 201 });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdminAndOrigin(req);
  if (gate.error) return gate.error;
  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Lead nicht gefunden" }, { status: 404 });

  const jetzt = new Date().toISOString();
  const { data, error } = await gate.adminSupabase
    .from("werkstatt_auftraege")
    .update({ status: "zurueckgezogen", erledigt_am: jetzt, updated_at: jetzt })
    .eq("lead_id", id)
    .eq("status", "neu")
    .select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data || data.length === 0) {
    return NextResponse.json(
      { error: "Kein Auftrag zum Zurückziehen. Ist er schon abgeholt, kannst du ihn im Dorf als nicht machbar melden." },
      { status: 409 }
    );
  }
  return NextResponse.json({ ok: true });
}
