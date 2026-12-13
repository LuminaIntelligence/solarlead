// Tests für src/lib/werkstatt/regeln.ts
// Ausführen: node --test tests/werkstatt/   (Node 22.18+/24 lädt .ts direkt)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  neuerSchluessel,
  schluesselHash,
  schluesselFormOk,
  hashGleich,
  bestellungSchema,
  ergebnisSchema,
  wechselErlaubt,
  dateiTyp,
  sichererName,
  nameGueltig,
  auftragsNummer,
} from "../../src/lib/werkstatt/regeln.ts";

test("Schlüssel: Form, Hash, Vergleich", () => {
  const s = neuerSchluessel();
  assert.ok(schluesselFormOk(s));
  assert.equal(s.length, "werkstatt_".length + 43);
  assert.notEqual(neuerSchluessel(), s);
  const h = schluesselHash(s);
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.ok(hashGleich(h, schluesselHash(s)));
  assert.ok(!hashGleich(h, schluesselHash(neuerSchluessel())));
  assert.ok(!hashGleich(h, "abc"));
  for (const falsch of [null, "", "werkstatt_kurz", "gsk_" + "a".repeat(43), s + "x", s.replace("werkstatt_", "werkstatt-")]) {
    assert.ok(!schluesselFormOk(falsch), String(falsch));
  }
});

test("Bestellung: nur bekannte Arten und Felder", () => {
  assert.ok(bestellungSchema.safeParse({ art: "belegung" }).success);
  assert.ok(bestellungSchema.safeParse({ art: "studie", verbrauch_kwh_jahr: 250000, strompreis_ct: 22.5 }).success);
  assert.ok(bestellungSchema.safeParse({ art: "studie", verbrauch_kwh_jahr: null, strompreis_ct: null }).success);
  assert.ok(!bestellungSchema.safeParse({ art: "angebot" }).success);
  assert.ok(!bestellungSchema.safeParse({ art: "bericht", strompreis_ct: -1 }).success);
  assert.ok(!bestellungSchema.safeParse({ art: "bericht", strompreis_ct: 500 }).success);
  assert.ok(!bestellungSchema.safeParse({ art: "bericht", lead_id: "x" }).success, "keine fremden Felder");
});

test("Ergebnis: fertig und nicht_machbar", () => {
  const ok = {
    status: "fertig",
    ergebnis: { kwp: 695.5, module: 1512, ertrag_kwh: 648900, spezifisch_kwh_kwp: 933, verbrauch_quelle: "branchenwert", geprueft_am: "2026-12-12T10:05:00Z" },
  };
  assert.ok(ergebnisSchema.safeParse(ok).success);
  assert.ok(!ergebnisSchema.safeParse({ ...ok, ergebnis: { ...ok.ergebnis, module: 1.5 } }).success);
  assert.ok(!ergebnisSchema.safeParse({ ...ok, ergebnis: { ...ok.ergebnis, firma: "x" } }).success, "keine fremden Felder");
  assert.ok(!ergebnisSchema.safeParse({ status: "fertig" }).success);
  assert.ok(ergebnisSchema.safeParse({ status: "nicht_machbar", grund: "Kein Gebäudemodell im Land" }).success);
  assert.ok(!ergebnisSchema.safeParse({ status: "nicht_machbar", grund: "" }).success);
  assert.ok(!ergebnisSchema.safeParse({ status: "zurueckgezogen" }).success);
});

test("Statuswechsel", () => {
  assert.ok(wechselErlaubt("neu", "abgeholt"));
  assert.ok(wechselErlaubt("neu", "zurueckgezogen"));
  assert.ok(wechselErlaubt("abgeholt", "abgeholt"));
  assert.ok(wechselErlaubt("abgeholt", "fertig"));
  assert.ok(wechselErlaubt("abgeholt", "nicht_machbar"));
  assert.ok(!wechselErlaubt("neu", "fertig"), "erst abholen, dann Ergebnis");
  assert.ok(!wechselErlaubt("abgeholt", "zurueckgezogen"));
  assert.ok(!wechselErlaubt("fertig", "abgeholt"));
  assert.ok(!wechselErlaubt("fertig", "fertig"), "kein zweites Ergebnis");
  assert.ok(!wechselErlaubt("zurueckgezogen", "abgeholt"));
  assert.ok(!wechselErlaubt("quatsch", "abgeholt"));
});

test("Dateien: Typ an den Bytes, sichere Namen", () => {
  assert.equal(dateiTyp(Buffer.from("%PDF-1.7\n")), "pdf");
  assert.equal(dateiTyp(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "png");
  assert.equal(dateiTyp(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "jpg");
  assert.equal(dateiTyp(Buffer.from("<html><script>")), null);
  assert.equal(dateiTyp(Buffer.from("MZ\x90\x00")), null);
  assert.equal(dateiTyp(Buffer.alloc(0)), null);

  assert.equal(sichererName("Simulationsbericht SL-0012.pdf", "pdf"), "Simulationsbericht-SL-0012.pdf");
  assert.equal(sichererName("../../etc/passwd", "pdf"), "etc-passwd.pdf");
  assert.equal(sichererName("bild.exe", "png"), "bild.png");
  assert.equal(sichererName("Dächer über Öl.png", "png"), "Dacher-uber-Ol.png");
  assert.equal(sichererName("....", "jpg"), "datei.jpg");
  assert.ok(sichererName("x".repeat(300) + ".pdf", "pdf").length <= 64);
  for (const n of ["Simulationsbericht-SL-0012.pdf", "a.png", "datei.jpg", sichererName("x".repeat(300), "pdf")]) assert.ok(nameGueltig(n), n);
  for (const n of ["../a.pdf", "a.exe", "a b.pdf", ".pdf", "a.pdf/..", "", null, "a\\b.pdf"]) assert.ok(!nameGueltig(n), String(n));
});

test("Auftragsnummer", () => {
  assert.equal(auftragsNummer(12), "SL-0012");
  assert.equal(auftragsNummer(12345), "SL-12345");
});

import { kontakteAuswaehlen, websiteKurz, auftragFuerWerkstatt, MAX_KONTAKTE } from "../../src/lib/werkstatt/regeln.ts";

test("Kontakte: höchstens drei, nur Name und Rolle, Geschäftsführung zuerst", () => {
  const roh = [
    { name: "Anna Lager", title: "Lagerleitung", seniority: "manager", email: "a@x.de", phone: "123" },
    { name: "Bernd Chef", title: "Geschäftsführer", seniority: null, email: "b@x.de" },
    { name: "Clara Vertrieb", title: "Vertrieb", seniority: "senior" },
    { name: "Dora Prokura", title: "Prokuristin", seniority: "director" },
    { name: "  ", title: "leer" },
    { name: "Bernd Chef", title: "doppelt" },
  ];
  const k = kontakteAuswaehlen(roh);
  assert.equal(k.length, MAX_KONTAKTE);
  assert.deepEqual(k[0], { name: "Bernd Chef", rolle: "Geschäftsführer" });
  assert.equal(k[1].name, "Dora Prokura");
  for (const x of k) assert.deepEqual(Object.keys(x).sort(), ["name", "rolle"]);
  assert.equal(kontakteAuswaehlen([{ name: "X Y", title: "Einkauf", is_primary: true }, { name: "Inhaber Z", title: "Inhaber" }])[0].name, "X Y");
  assert.deepEqual(kontakteAuswaehlen(null), []);
  assert.equal(kontakteAuswaehlen([{ name: "<b>Max</b> Muster", title: null }])[0].name, "b Max /b Muster");
});

test("Website: nur der Rechnername", () => {
  assert.equal(websiteKurz("https://www.baeckerei-beispiel.de/filialen?x=1"), "baeckerei-beispiel.de");
  assert.equal(websiteKurz("baeckerei.de"), "baeckerei.de");
  assert.equal(websiteKurz("javascript:alert(1)"), null);
  assert.equal(websiteKurz(""), null);
  assert.equal(websiteKurz(null), null);
});

test("Auftrag für die Werkstatt: Firma und Kontakte, keine E-Mail", () => {
  const a = auftragFuerWerkstatt(
    { id: "11111111-1111-1111-1111-111111111111", nr: 1, lead_id: "l", art: "studie", status: "neu", angefordert_am: "2026-12-13", verbrauch_kwh_jahr: null, strompreis_ct: null },
    { company_name: "Bäckerei Beispiel GmbH", website: "http://beispiel.de", city: "Erfurt", category: "food_production", latitude: 50, longitude: 11 },
    null,
    [{ name: "Max Muster", title: "Geschäftsführer", email: "m@x.de", phone: "1" }],
  );
  assert.equal(a.nummer, "SL-0001");
  assert.equal(a.firma, "Bäckerei Beispiel GmbH");
  assert.equal(a.website, "beispiel.de");
  assert.deepEqual(a.kontakte, [{ name: "Max Muster", rolle: "Geschäftsführer" }]);
  const json = JSON.stringify(a);
  assert.ok(!json.includes("m@x.de") && !json.includes("email") && !json.includes("phone"));
  assert.equal(a.google, null);
});
