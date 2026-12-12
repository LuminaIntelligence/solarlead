"use client";

/**
 * System-Einstellungen: Schlüssel für die Solarwerkstatt im GreenScout-Dorf.
 * Der neue Schlüssel wird genau einmal angezeigt; SolarLead speichert nur den Hash.
 */
import { useEffect, useState } from "react";
import { Copy, Factory, KeyRound, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/use-toast";

interface Aktiv {
  hinweis: string;
  erstellt_am: string;
  zuletzt_am: string | null;
}

const datum = (s: string) => new Date(s).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });

export function WerkstattSchluesselCard() {
  const { toast } = useToast();
  const [aktiv, setAktiv] = useState<Aktiv | null>(null);
  const [laden, setLaden] = useState(true);
  const [neu, setNeu] = useState<string | null>(null);
  const [erzeugt, setErzeugt] = useState(false);

  useEffect(() => {
    fetch("/api/admin/werkstatt-schluessel", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { aktiv: null }))
      .then((d) => setAktiv(d.aktiv ?? null))
      .finally(() => setLaden(false));
  }, []);

  async function erzeugen() {
    if (aktiv && !confirm("Neuen Schlüssel erzeugen? Der alte gilt dann sofort nicht mehr; im Dorf muss der neue eingetragen werden.")) return;
    setErzeugt(true);
    const r = await fetch("/api/admin/werkstatt-schluessel", { method: "POST" });
    const d = await r.json().catch(() => ({}));
    setErzeugt(false);
    if (!r.ok) {
      toast({ title: "Fehler", description: d.error ?? "Konnte keinen Schlüssel erzeugen.", variant: "destructive" });
      return;
    }
    setNeu(d.schluessel);
    setAktiv({ hinweis: String(d.schluessel).slice(-4), erstellt_am: new Date().toISOString(), zuletzt_am: null });
  }

  async function kopieren() {
    if (!neu) return;
    await navigator.clipboard.writeText(neu);
    toast({ title: "Kopiert", description: "Jetzt im Dorf nach der Anleitung eintragen." });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Factory className="h-5 w-5" />
          Solarwerkstatt (GreenScout-Dorf)
        </CardTitle>
        <CardDescription>
          Mit diesem Schlüssel holt die Solarwerkstatt Aufträge ab und gibt geprüfte Ergebnisse zurück. Er kann nur das,
          sonst nichts. SolarLead speichert nur einen Fingerabdruck davon.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {laden ? (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        ) : aktiv ? (
          <p className="text-sm text-muted-foreground">
            Aktiver Schlüssel endet auf <span className="font-mono">…{aktiv.hinweis}</span>, erstellt {datum(aktiv.erstellt_am)}
            {aktiv.zuletzt_am ? `, zuletzt benutzt ${datum(aktiv.zuletzt_am)}` : ", noch nicht benutzt"}.
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Noch kein Schlüssel angelegt.</p>
        )}

        {neu ? (
          <div className="space-y-2 rounded-md border border-amber-300 bg-amber-50 p-3">
            <p className="text-sm font-medium text-amber-900">Nur jetzt sichtbar. Kopieren und im Dorf eintragen.</p>
            <code className="block break-all rounded bg-white px-2 py-1.5 text-xs">{neu}</code>
            <Button size="sm" variant="outline" onClick={kopieren} className="gap-2">
              <Copy className="h-4 w-4" /> Kopieren
            </Button>
          </div>
        ) : null}

        <Button onClick={erzeugen} disabled={erzeugt} variant={aktiv ? "outline" : "default"} className="gap-2">
          {erzeugt ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
          {aktiv ? "Neuen Schlüssel erzeugen" : "Schlüssel erzeugen"}
        </Button>
      </CardContent>
    </Card>
  );
}
