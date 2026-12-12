/**
 * GET /api/leads/[id]/werkstatt/datei?auftrag=<uuid>&name=<datei>
 *
 * Liefert eine Datei der Solarwerkstatt (PDF/Bild) von der Server-Festplatte aus.
 * Nur angemeldet mit Admin-Rolle; nur Dateien, die im Auftrag eingetragen sind.
 */
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth/admin-gate";
import { UUID_RE, dateiLesen } from "@/lib/werkstatt/server";
import { nameGueltig } from "@/lib/werkstatt/regeln";

const MIME: Record<string, string> = { pdf: "application/pdf", png: "image/png", jpg: "image/jpeg" };

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireAdmin();
  if (gate.error) return gate.error;

  const { id } = await params;
  const url = new URL(req.url);
  const auftragId = url.searchParams.get("auftrag") ?? "";
  const name = url.searchParams.get("name");
  if (!UUID_RE.test(id) || !UUID_RE.test(auftragId) || !nameGueltig(name)) {
    return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 });
  }

  const { data: auftrag } = await gate.adminSupabase
    .from("werkstatt_auftraege")
    .select("id, dateien")
    .eq("id", auftragId)
    .eq("lead_id", id)
    .maybeSingle();
  const eintrag = ((auftrag?.dateien ?? []) as { name: string; typ: string }[]).find((d) => d.name === name);
  if (!eintrag) return NextResponse.json({ error: "Nicht gefunden" }, { status: 404 });

  let inhalt: Buffer;
  try {
    inhalt = await dateiLesen(auftragId, name);
  } catch {
    return NextResponse.json({ error: "Datei fehlt auf dem Server" }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(inhalt), {
    headers: {
      "Content-Type": MIME[eintrag.typ] ?? "application/octet-stream",
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
