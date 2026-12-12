/**
 * POST /api/werkstatt/auftraege/[id]/ergebnis   (multipart/form-data)
 *
 * Die Solarwerkstatt gibt das von Sebastian geprüfte Ergebnis zurück:
 *   - Feld "meldung": JSON nach ergebnisSchema (status fertig | nicht_machbar)
 *   - Felder "datei": bis zu MAX_DATEIEN Dateien (PDF, PNG, JPEG; Typ wird
 *     an den ersten Bytes erkannt, die Endung aus dem Upload zählt nicht)
 *
 * Nur ein Auftrag im Status "abgeholt" nimmt ein Ergebnis an; danach ist er
 * abgeschlossen. Dateien liegen auf der Server-Festplatte, nicht in Supabase.
 */
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { UUID_RE, dateiSpeichern, werkstattSchluesselPruefen } from "@/lib/werkstatt/server";
import {
  MAX_DATEI_BYTES,
  MAX_DATEIEN,
  dateiTyp,
  ergebnisSchema,
  sichererName,
  wechselErlaubt,
} from "@/lib/werkstatt/regeln";

export const maxDuration = 60;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const nein = await werkstattSchluesselPruefen(req);
  if (nein) return nein;

  const { id } = await params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Auftrag nicht gefunden" }, { status: 404 });

  const laenge = Number(req.headers.get("content-length") ?? "0");
  if (laenge > MAX_DATEIEN * MAX_DATEI_BYTES + 1024 * 1024) {
    return NextResponse.json({ error: "Zu groß" }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "multipart/form-data erwartet" }, { status: 400 });
  }

  let meldung;
  try {
    meldung = ergebnisSchema.parse(JSON.parse(String(form.get("meldung") ?? "")));
  } catch (e) {
    return NextResponse.json({ error: "Meldung ungültig", detail: e instanceof Error ? e.message.slice(0, 500) : null }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: auftrag } = await admin.from("werkstatt_auftraege").select("id, status").eq("id", id).maybeSingle();
  if (!auftrag) return NextResponse.json({ error: "Auftrag nicht gefunden" }, { status: 404 });
  if (!wechselErlaubt(auftrag.status as string, meldung.status)) {
    return NextResponse.json({ error: `Auftrag ist ${auftrag.status}` }, { status: 409 });
  }

  // Dateien prüfen, bevor irgendetwas geschrieben wird
  const eingang = form.getAll("datei").filter((d): d is File => typeof d === "object" && d !== null && "arrayBuffer" in d);
  if (meldung.status === "nicht_machbar" && eingang.length > 0) {
    return NextResponse.json({ error: "Bei nicht_machbar keine Dateien" }, { status: 400 });
  }
  if (eingang.length > MAX_DATEIEN) return NextResponse.json({ error: `Höchstens ${MAX_DATEIEN} Dateien` }, { status: 400 });

  const dateien: { name: string; typ: string; bytes: number; inhalt: Buffer }[] = [];
  const namen = new Set<string>();
  for (const f of eingang) {
    if (f.size === 0 || f.size > MAX_DATEI_BYTES) return NextResponse.json({ error: "Datei leer oder zu groß" }, { status: 400 });
    const inhalt = Buffer.from(await f.arrayBuffer());
    const typ = dateiTyp(inhalt.subarray(0, 8));
    if (!typ) return NextResponse.json({ error: "Nur PDF, PNG oder JPEG" }, { status: 400 });
    let name = sichererName(f.name || "datei", typ);
    for (let i = 2; namen.has(name); i++) name = sichererName(`${f.name || "datei"}-${i}`, typ);
    namen.add(name);
    dateien.push({ name, typ, bytes: inhalt.length, inhalt });
  }

  for (const d of dateien) await dateiSpeichern(id, d.name, d.inhalt);

  const jetzt = new Date().toISOString();
  const aenderung =
    meldung.status === "fertig"
      ? {
          status: "fertig",
          ergebnis: meldung.ergebnis,
          dateien: dateien.map(({ name, typ, bytes }) => ({ name, typ, bytes })),
          erledigt_am: jetzt,
          updated_at: jetzt,
        }
      : { status: "nicht_machbar", grund: meldung.grund, erledigt_am: jetzt, updated_at: jetzt };

  const { data: geaendert, error } = await admin
    .from("werkstatt_auftraege")
    .update(aenderung)
    .eq("id", id)
    .eq("status", "abgeholt")
    .select("id");
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!geaendert || geaendert.length === 0) {
    return NextResponse.json({ error: "Auftrag wurde inzwischen schon abgeschlossen" }, { status: 409 });
  }
  return NextResponse.json({ ok: true, status: meldung.status, dateien: dateien.length });
}
