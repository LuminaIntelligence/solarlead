"use client";

/**
 * Karte "Solarwerkstatt" im Reiter Solar der Lead-Seite.
 *
 * Bestellt eine Belegung, einen Simulationsbericht oder eine Machbarkeitsstudie
 * bei der Solarwerkstatt im GreenScout-Dorf und zeigt Stand und Ergebnis.
 * Vorerst nur für Admins: Für alle anderen antwortet die API mit 403 und die
 * Karte rendert nichts.
 */
import { useCallback, useEffect, useState } from "react";
import { Factory, FileText, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/components/ui/use-toast";

type Art = "belegung" | "bericht" | "studie";
type Status = "neu" | "abgeholt" | "fertig" | "nicht_machbar" | "zurueckgezogen";

interface Ergebnis {
  kwp: number;
  module: number;
  ertrag_kwh: number;
  spezifisch_kwh_kwp?: number;
  verbrauch_kwh_jahr?: number;
  verbrauch_quelle?: "eigene_werte" | "branchenwert";
  strompreis_ct?: number;
  eigenverbrauch_prozent?: number;
  hinweis?: string;
  geprueft_am: string;
}

interface Auftrag {
  id: string;
  nummer: string;
  art: Art;
  status: Status;
  angefordert_am: string;
  erledigt_am: string | null;
  ergebnis: Ergebnis | null;
  dateien: { name: string; typ: string; bytes: number }[];
  grund: string | null;
}

export interface GoogleWerte {
  module: number | null;
  kwp: number | null;
  ertrag_kwh: number | null;
}

const ARTEN: { wert: Art; titel: string; text: string }[] = [
  { wert: "belegung", titel: "Belegung", text: "Module, kWp, Ertrag, Bild vorher und nachher" },
  { wert: "bericht", titel: "Simulationsbericht", text: "dazu der Bericht als PDF" },
  { wert: "studie", titel: "Machbarkeitsstudie", text: "dazu die Studie mit Wirtschaftlichkeit" },
];

const ART_NAME: Record<Art, string> = { belegung: "Belegung", bericht: "Simulationsbericht", studie: "Machbarkeitsstudie" };

const zahl = (n: number | null | undefined, stellen = 0) =>
  n == null ? "–" : n.toLocaleString("de-DE", { maximumFractionDigits: stellen });
const datum = (s: string) =>
  new Date(s).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** "12.345" oder "12345,5" → Zahl; leer → null; Unsinn → NaN */
function eingabeZahl(s: string): number | null {
  const t = s.trim().replace(/\./g, "").replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : NaN;
}

export function WerkstattAuftrag({ leadId, google }: { leadId: string; google: GoogleWerte | null }) {
  const { toast } = useToast();
  const [laden, setLaden] = useState(true);
  const [erlaubt, setErlaubt] = useState(false);
  const [auftraege, setAuftraege] = useState<Auftrag[]>([]);
  const [art, setArt] = useState<Art>("belegung");
  const [verbrauch, setVerbrauch] = useState("");
  const [preis, setPreis] = useState("");
  const [sendet, setSendet] = useState(false);
  const [formOffen, setFormOffen] = useState(false);

  const holen = useCallback(async () => {
    const r = await fetch(`/api/leads/${leadId}/werkstatt`, { cache: "no-store" });
    if (r.status === 401 || r.status === 403) {
      setErlaubt(false);
    } else if (r.ok) {
      setErlaubt(true);
      setAuftraege(((await r.json()).auftraege ?? []) as Auftrag[]);
    }
    setLaden(false);
  }, [leadId]);

  useEffect(() => {
    holen();
  }, [holen]);

  if (laden || !erlaubt) return null;

  const offen = auftraege.find((a) => a.status === "neu" || a.status === "abgeholt");
  const letzter = auftraege.find((a) => a.status === "fertig" || a.status === "nicht_machbar");
  const zeigeForm = !offen && (formOffen || !letzter);

  async function bestellen() {
    const v = eingabeZahl(verbrauch);
    const p = eingabeZahl(preis);
    if (Number.isNaN(v) || Number.isNaN(p)) {
      toast({ title: "Bitte prüfen", description: "Verbrauch und Strompreis als Zahl eingeben oder leer lassen.", variant: "destructive" });
      return;
    }
    setSendet(true);
    const r = await fetch(`/api/leads/${leadId}/werkstatt`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ art, verbrauch_kwh_jahr: v, strompreis_ct: p }),
    });
    setSendet(false);
    if (r.ok) {
      setFormOffen(false);
      toast({ title: "Auftrag angelegt", description: "Die Solarwerkstatt holt ihn ab, sobald der PC im Büro läuft." });
      holen();
    } else {
      const e = await r.json().catch(() => ({}));
      toast({ title: "Nicht angelegt", description: e.error ?? "Unbekannter Fehler", variant: "destructive" });
    }
  }

  async function zurueckziehen() {
    if (!confirm("Auftrag zurückziehen?")) return;
    const r = await fetch(`/api/leads/${leadId}/werkstatt`, { method: "DELETE" });
    const e = await r.json().catch(() => ({}));
    if (r.ok) holen();
    else toast({ title: "Nicht zurückgezogen", description: e.error ?? "Unbekannter Fehler", variant: "destructive" });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Factory className="h-5 w-5" />
          Solarwerkstatt
        </CardTitle>
        <CardDescription>
          Die Solarwerkstatt im GreenScout-Dorf belegt das Dach mit unseren Regeln (Randabstände, Aufbauten) und rechnet mit
          Wetterdaten des Deutschen Wetterdienstes. Sebastian prüft jedes Ergebnis, bevor es hier erscheint.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {offen ? (
          <div className="space-y-2">
            <Badge variant="secondary" className="bg-amber-100 text-amber-900">
              {offen.status === "neu" ? "wartet auf die Solarwerkstatt" : "in Arbeit in der Solarwerkstatt"}
            </Badge>
            <p className="text-sm text-muted-foreground">
              {offen.nummer}, {ART_NAME[offen.art]}, angefordert am {datum(offen.angefordert_am)}.{" "}
              {offen.status === "neu"
                ? "Gerechnet wird, sobald der PC im Büro läuft; meist nach wenigen Minuten, sonst am nächsten Morgen."
                : "Das Ergebnis erscheint hier, sobald es im Dorf geprüft ist."}
            </p>
            {offen.status === "neu" && (
              <Button variant="outline" size="sm" onClick={zurueckziehen}>
                Auftrag zurückziehen
              </Button>
            )}
          </div>
        ) : null}

        {letzter?.status === "fertig" && letzter.ergebnis && !formOffen ? (
          <div className="space-y-3">
            <Badge variant="secondary" className="bg-green-100 text-green-800">
              fertig, geprüft am {datum(letzter.ergebnis.geprueft_am || letzter.erledigt_am || letzter.angefordert_am)}
            </Badge>
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="border-b text-muted-foreground">
                  <th className="py-1.5 text-left font-medium" />
                  <th className="py-1.5 text-right font-medium">Solarwerkstatt</th>
                  <th className="py-1.5 text-right font-medium">Google</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-b">
                  <td className="py-1.5">Module</td>
                  <td className="py-1.5 text-right">{zahl(letzter.ergebnis.module)}</td>
                  <td className="py-1.5 text-right">{zahl(google?.module)}</td>
                </tr>
                <tr className="border-b">
                  <td className="py-1.5">Anlagenleistung</td>
                  <td className="py-1.5 text-right">{zahl(letzter.ergebnis.kwp, 1)} kWp</td>
                  <td className="py-1.5 text-right">{google?.kwp != null ? `${zahl(google.kwp, 1)} kWp` : "–"}</td>
                </tr>
                <tr className="border-b">
                  <td className="py-1.5">Ertrag im Jahr</td>
                  <td className="py-1.5 text-right">{zahl(letzter.ergebnis.ertrag_kwh)} kWh</td>
                  <td className="py-1.5 text-right">{google?.ertrag_kwh != null ? `${zahl(google.ertrag_kwh)} kWh` : "–"}</td>
                </tr>
                {letzter.ergebnis.spezifisch_kwh_kwp != null && (
                  <tr className="border-b">
                    <td className="py-1.5">Spezifischer Ertrag</td>
                    <td className="py-1.5 text-right">{zahl(letzter.ergebnis.spezifisch_kwh_kwp)} kWh/kWp</td>
                    <td className="py-1.5 text-right">–</td>
                  </tr>
                )}
                {letzter.ergebnis.verbrauch_kwh_jahr != null && (
                  <tr className="border-b">
                    <td className="py-1.5">
                      Verbrauch im Jahr{" "}
                      <span className="text-muted-foreground">
                        ({letzter.ergebnis.verbrauch_quelle === "eigene_werte" ? "eigene Werte" : "Branchenwert"})
                      </span>
                    </td>
                    <td className="py-1.5 text-right">{zahl(letzter.ergebnis.verbrauch_kwh_jahr)} kWh</td>
                    <td className="py-1.5 text-right">–</td>
                  </tr>
                )}
              </tbody>
            </table>
            {letzter.ergebnis.hinweis ? <p className="text-sm text-muted-foreground">{letzter.ergebnis.hinweis}</p> : null}
            {letzter.dateien.length > 0 && (
              <ul className="space-y-1 text-sm">
                {letzter.dateien.map((d) => (
                  <li key={d.name}>
                    <a
                      className="inline-flex items-center gap-1.5 text-primary underline-offset-4 hover:underline"
                      href={`/api/leads/${leadId}/werkstatt/datei?auftrag=${letzter.id}&name=${encodeURIComponent(d.name)}`}
                      target="_blank"
                      rel="noopener"
                    >
                      <FileText className="h-4 w-4" />
                      {d.name} ({zahl(d.bytes / 1024 / 1024, 1)} MB)
                    </a>
                  </li>
                ))}
              </ul>
            )}
            {!offen && (
              <Button variant="outline" size="sm" onClick={() => setFormOffen(true)}>
                Neu rechnen lassen
              </Button>
            )}
          </div>
        ) : null}

        {letzter?.status === "nicht_machbar" && !formOffen ? (
          <div className="space-y-2">
            <Badge variant="secondary">nicht machbar</Badge>
            <p className="text-sm text-muted-foreground">
              {letzter.nummer}: {letzter.grund}
            </p>
            {!offen && (
              <Button variant="outline" size="sm" onClick={() => setFormOffen(true)}>
                Erneut anfordern
              </Button>
            )}
          </div>
        ) : null}

        {zeigeForm ? (
          <div className="space-y-4">
            <fieldset className="space-y-2">
              <legend className="mb-1 text-sm font-medium">Was brauchst du?</legend>
              {ARTEN.map((a) => (
                <label key={a.wert} className="flex cursor-pointer items-baseline gap-2 text-sm">
                  <input type="radio" name={`werkstatt-art-${leadId}`} checked={art === a.wert} onChange={() => setArt(a.wert)} />
                  <span>
                    {a.titel} <span className="block text-xs text-muted-foreground">{a.text}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {art === "studie" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={`werkstatt-verbrauch-${leadId}`}>Stromverbrauch im Jahr (kWh)</Label>
                  <Input
                    id={`werkstatt-verbrauch-${leadId}`}
                    inputMode="decimal"
                    placeholder="leer = Branchenwert"
                    value={verbrauch}
                    onChange={(e) => setVerbrauch(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor={`werkstatt-preis-${leadId}`}>Strompreis netto (ct/kWh)</Label>
                  <Input
                    id={`werkstatt-preis-${leadId}`}
                    inputMode="decimal"
                    placeholder="leer = Durchschnitt"
                    value={preis}
                    onChange={(e) => setPreis(e.target.value)}
                  />
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Liegt eine Stromrechnung vor, trag die Werte ein; das macht die Studie genauer. Ohne Angaben rechnet sie mit
                  Durchschnittswerten der Branche und Größe und schreibt das dazu. Du kannst die Werte beim Prüfen im Dorf noch
                  ändern.
                </p>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button onClick={bestellen} disabled={sendet}>
                {sendet && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Auftrag an die Solarwerkstatt
              </Button>
              {formOffen && (
                <Button variant="ghost" onClick={() => setFormOffen(false)}>
                  Abbrechen
                </Button>
              )}
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
