/**
 * Solarwerkstatt: Server-Helfer (Schlüssel prüfen, Dateien auf der Festplatte).
 *
 * Die PDFs und Bilder liegen bewusst NICHT im Supabase-Storage (Free-Tier,
 * Egress-Grenzen), sondern auf der Festplatte des SolarLead-Servers außerhalb
 * des Projektordners. Ausgeliefert werden sie nur über eine angemeldete Route.
 */
import path from "path";
import { promises as fs } from "fs";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashGleich, nameGueltig, schluesselFormOk, schluesselHash } from "./regeln";

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Ordner für die Dateien. Standard: neben dem Projektordner, z. B. /opt/solarlead-werkstatt-dateien */
export function dateienOrdner(): string {
  return process.env.WERKSTATT_DATEIEN_DIR || path.resolve(process.cwd(), "..", "solarlead-werkstatt-dateien");
}

export function dateiPfad(auftragId: string, name: string): string {
  if (!UUID_RE.test(auftragId) || !nameGueltig(name)) throw new Error("ungültiger Dateipfad");
  const basis = dateienOrdner();
  const voll = path.resolve(basis, auftragId.toLowerCase(), name);
  if (!voll.startsWith(path.resolve(basis) + path.sep)) throw new Error("ungültiger Dateipfad");
  return voll;
}

export async function dateiSpeichern(auftragId: string, name: string, inhalt: Buffer): Promise<void> {
  const ziel = dateiPfad(auftragId, name);
  await fs.mkdir(path.dirname(ziel), { recursive: true, mode: 0o750 });
  await fs.writeFile(ziel, inhalt, { mode: 0o640 });
}

export async function dateiLesen(auftragId: string, name: string): Promise<Buffer> {
  return fs.readFile(dateiPfad(auftragId, name));
}

/**
 * Prüft den Header `x-werkstatt-key` gegen die gespeicherten Hashes.
 * Gibt bei Erfolg null zurück, sonst die fertige 401-Antwort.
 */
export async function werkstattSchluesselPruefen(req: Request): Promise<NextResponse | null> {
  const nein = NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const schluessel = req.headers.get("x-werkstatt-key");
  if (!schluesselFormOk(schluessel)) return nein;
  const hash = schluesselHash(schluessel);

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("werkstatt_schluessel")
    .select("id, hash")
    .is("widerrufen_am", null);
  if (error) {
    console.error("[werkstatt] Schlüsselprüfung fehlgeschlagen:", error.message);
    return NextResponse.json({ error: "Auth check failed" }, { status: 500 });
  }
  const treffer = (data ?? []).find((r) => hashGleich(r.hash as string, hash));
  if (!treffer) return nein;

  await admin.from("werkstatt_schluessel").update({ zuletzt_am: new Date().toISOString() }).eq("id", treffer.id);
  return null;
}
