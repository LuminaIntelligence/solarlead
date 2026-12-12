-- Solarwerkstatt-Aufträge (GreenScout-Dorf, Schritt 2)
--
-- Ein Admin bestellt am Lead eine Belegung, einen Simulationsbericht oder eine
-- Machbarkeitsstudie. Die Solarwerkstatt im GreenScout-Dorf holt offene Aufträge
-- über /api/werkstatt/* ab (eigener Schlüssel, nur Hash gespeichert), rechnet,
-- und Sebastian gibt das geprüfte Ergebnis von dort zurück.
--
-- Beide Tabellen haben RLS ohne Policies: Zugriff nur über den Service-Role-
-- Client in den API-Routen, die selbst prüfen (Admin-Rolle bzw. Schlüssel).

CREATE TABLE IF NOT EXISTS werkstatt_auftraege (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nr                 bigint GENERATED ALWAYS AS IDENTITY UNIQUE,     -- sichtbar als SL-0012
  lead_id            uuid NOT NULL REFERENCES solar_lead_mass(id) ON DELETE CASCADE,
  art                text NOT NULL CHECK (art IN ('belegung', 'bericht', 'studie')),
  status             text NOT NULL DEFAULT 'neu'
                     CHECK (status IN ('neu', 'abgeholt', 'fertig', 'nicht_machbar', 'zurueckgezogen')),
  -- optionale eigene Werte (sonst rechnet die Studie mit Branchenwerten)
  verbrauch_kwh_jahr numeric CHECK (verbrauch_kwh_jahr IS NULL OR (verbrauch_kwh_jahr > 0 AND verbrauch_kwh_jahr < 1e9)),
  strompreis_ct      numeric CHECK (strompreis_ct IS NULL OR (strompreis_ct > 0 AND strompreis_ct < 200)),
  angefordert_von    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  angefordert_am     timestamptz NOT NULL DEFAULT now(),
  abgeholt_am        timestamptz,
  erledigt_am        timestamptz,
  ergebnis           jsonb,          -- Zahlen der Solarwerkstatt (kwp, module, ertrag_kwh, ...)
  dateien            jsonb NOT NULL DEFAULT '[]'::jsonb,  -- [{name, typ, bytes}] auf der Server-Festplatte
  grund              text,           -- bei nicht_machbar
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_werkstatt_auftraege_lead
  ON werkstatt_auftraege(lead_id, angefordert_am DESC);
CREATE INDEX IF NOT EXISTS idx_werkstatt_auftraege_offen
  ON werkstatt_auftraege(status, angefordert_am) WHERE status IN ('neu', 'abgeholt');
-- höchstens ein offener Auftrag je Lead
CREATE UNIQUE INDEX IF NOT EXISTS uq_werkstatt_auftraege_offen_je_lead
  ON werkstatt_auftraege(lead_id) WHERE status IN ('neu', 'abgeholt');

ALTER TABLE werkstatt_auftraege ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS werkstatt_schluessel (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hash         text NOT NULL UNIQUE,        -- sha256 hex des Schlüssels; der Schlüssel selbst wird nie gespeichert
  hinweis      text NOT NULL,               -- die letzten 4 Zeichen, zum Wiedererkennen
  erstellt_von uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  erstellt_am  timestamptz NOT NULL DEFAULT now(),
  zuletzt_am   timestamptz,
  widerrufen_am timestamptz
);

ALTER TABLE werkstatt_schluessel ENABLE ROW LEVEL SECURITY;
