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
