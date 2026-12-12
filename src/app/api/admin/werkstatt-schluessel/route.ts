/**
 * Schlüssel für die Solarwerkstatt (GreenScout-Dorf).
 *
 * GET  → Stand: gibt es einen aktiven Schlüssel, seit wann, zuletzt benutzt
 * POST → erzeugt einen neuen Schlüssel, widerruft alle alten und gibt den
 *        neuen GENAU EINMAL zurück. Gespeichert wird nur sein sha256-Hash.
 */
import { NextResponse } from "next/server";
import { requireAdmin, requireAdminAndOrigin } from "@/lib/auth/admin-gate";
import { neuerSchluessel, schluesselHash } from "@/lib/werkstatt/regeln";

export async function GET() {
  const gate = await requireAdmin();
  if (gate.error) return gate.error;
  const { data, error } = await gate.adminSupabase
    .from("werkstatt_schluessel")
    .select("hinweis, erstellt_am, zuletzt_am")
    .is("widerrufen_am", null)
    .order("erstellt_am", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ aktiv: data ?? null });
}

export async function POST(req: Request) {
  const gate = await requireAdminAndOrigin(req);
  if (gate.error) return gate.error;

  const schluessel = neuerSchluessel();
  const jetzt = new Date().toISOString();
  const db = gate.adminSupabase;

  const { error: altErr } = await db.from("werkstatt_schluessel").update({ widerrufen_am: jetzt }).is("widerrufen_am", null);
  if (altErr) return NextResponse.json({ error: altErr.message }, { status: 500 });

  const { error } = await db.from("werkstatt_schluessel").insert({
    hash: schluesselHash(schluessel),
    hinweis: schluessel.slice(-4),
    erstellt_von: gate.user.id,
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  return NextResponse.json(
    { schluessel, hinweis: "Wird nur jetzt angezeigt. Im Dorf nach der Anleitung eintragen." },
    { headers: { "Cache-Control": "no-store" } }
  );
}
