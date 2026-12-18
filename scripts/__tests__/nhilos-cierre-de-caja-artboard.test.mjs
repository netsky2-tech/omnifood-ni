import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const DESIGN = path.join(ROOT, "design/nhilos-web-foundation");
const PAGE = path.join(DESIGN, "17-cierre-de-caja.html");
const BUILD = path.join(ROOT, "scripts/build-nhilos-web.mjs");
const DESIGN_JSON = path.join(DESIGN, "design.json");

const src = fs.readFileSync(PAGE, "utf8");
const stripTags = (s) => s.replace(/<[^>]+>/g, "");
const norm = (s) => stripTags(s).replace(/\s+/g, " ").trim();

const visibleText = src
  .replace(/<!--[\s\S]*?-->/g, " ")
  .replace(/<script[\s\S]*?<\/script>/gi, " ")
  .replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<[^>]+>/g, " ")
  .replace(/\s+/g, " ")
  .trim();

test("G01: single H1 with cierre de caja keyword, H2s in order, title <= 60, meta <= 155, canonical apex", () => {
  const h1s = [...src.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => norm(m[1]));
  assert.equal(h1s.length, 1);
  assert.equal(h1s[0], "Sistema de cierre de caja y arqueo ciego en Nicaragua");

  const h2s = [...src.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => norm(m[1]));
  assert.deepEqual(h2s, [
    "Cómo funciona el cierre de turno paso a paso",
    "Arqueo ciego, Corte Z, bloqueo y reporte para el contador",
    "Prueba el arqueo ciego en una demo guiada de 20 minutos",
    "Para pulperías, tiendas, cafeterías y restaurantes",
    "Preguntas frecuentes",
    "Agenda tu demo guiada de 20 minutos por llamada",
  ]);

  const title = src.match(/<title>([^<]+)<\/title>/)?.[1] ?? "";
  assert.ok(title.length > 0 && title.length <= 60, `title too long: ${title.length}`);
  const desc = src.match(/<meta name="description" content="([^"]+)"/)?.[1] ?? "";
  assert.ok(desc.length > 0 && desc.length <= 155, `meta description too long: ${desc.length}`);
  const canonical = src.match(/<link rel="canonical" href="([^"]+)"/)?.[1] ?? "";
  assert.equal(canonical, "https://nhilospos.com/software-pos/cierre-de-caja/");
});

test("G02: documented #1090 real cash-close flow (C$/US$ apertura, arqueo ciego, Corte X/Z varianza, bloqueo cuentas abiertas, contador)", () => {
  const lower = visibleText.toLowerCase();
  assert.ok(lower.includes("fondo inicial"), "missing apertura con fondo inicial");
  assert.ok(lower.includes("c$") && lower.includes("us$"), "missing C$/US$ bimoneda");
  assert.ok(lower.includes("arqueo ciego"), "missing arqueo ciego");
  assert.ok(lower.includes("corte x") && lower.includes("corte z"), "missing Corte X/Z");
  assert.ok(lower.includes("varianza") || lower.includes("diferencia"), "missing varianza/diferencia");
  assert.ok(lower.includes("cuentas abiertas") && lower.includes("bloque"), "missing bloqueo cuentas abiertas");
  assert.ok(lower.includes("contador") && lower.includes("export"), "missing export para contador");
});

test("G03: FAQPage JSON-LD == visible FAQ 100% parity + GEO Rule 1 (NHILOS POS + Nicaragua)", () => {
  const jsonldRaw = src.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(jsonldRaw, "missing JSON-LD");
  const parsed = JSON.parse(jsonldRaw);
  const faqNode = parsed["@graph"].find((n) => n["@type"] === "FAQPage");
  assert.ok(faqNode, "missing FAQPage node");

  const visibleCells = [...src.matchAll(/<div class="faq-cell"[^>]*>\s*<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)]
    .map((m) => ({ q: norm(m[1]), a: norm(m[2]) }));
  assert.equal(visibleCells.length, 5);
  assert.equal(faqNode.mainEntity.length, visibleCells.length);

  for (let i = 0; i < visibleCells.length; i++) {
    assert.equal(faqNode.mainEntity[i].name, visibleCells[i].q);
    assert.equal(faqNode.mainEntity[i].acceptedAnswer.text, visibleCells[i].a);
    const firstSentence = visibleCells[i].a.split(".")[0];
    assert.ok(
      firstSentence.includes("NHILOS POS") && firstSentence.includes("Nicaragua"),
      `FAQ #${i + 1} first sentence must contain NHILOS POS and Nicaragua`,
    );
  }
});

test("G04: forbidden claims guard (R8, no free/ticketera/ESC-POS/KDS/exportación contable)", () => {
  const lower = visibleText.toLowerCase();
  const forbidden = [
    "—",
    "gratis",
    "gratuita",
    "gratuito",
    "ticketera",
    "impresión externa",
    "esc-pos",
    "esc/pos",
    "kds",
    "exportación contable",
    "cero multas",
    "100%",
    "tiempo real",
    "instantáneo",
    "nunca pierdes",
    "iva incluido",
    "más iva",
  ];
  for (const term of forbidden) {
    assert.equal(lower.includes(term), false, `forbidden term found: ${term}`);
  }
});

test("G05: mid-page and closing CTAs (/demo/ + WhatsApp +505 8194 8526 utm_medium=cierre-de-caja), registration & inbound links", () => {
  assert.ok(src.includes('id="cta-medio"'));
  assert.ok(src.includes('id="demo"'));
  assert.ok(src.includes('href="/demo/"'));
  assert.ok(src.includes('href="https://wa.me/50581948526?utm_medium=cierre-de-caja"'));
  assert.ok(src.includes("+505 8194 8526"));

  const buildSrc = fs.readFileSync(BUILD, "utf8");
  assert.ok(buildSrc.includes('"17-cierre-de-caja.html"'));
  assert.ok(buildSrc.includes('"/software-pos/cierre-de-caja/"'));

  const designJson = JSON.parse(fs.readFileSync(DESIGN_JSON, "utf8"));
  assert.ok(designJson.artboards.some((a) => a.file === "17-cierre-de-caja.html"));

  for (const inbound of ["05-home-geo.html", "06-software-pos.html", "09-inventario.html", "08-facturacion-dgi.html"]) {
    const html = fs.readFileSync(path.join(DESIGN, inbound), "utf8");
    assert.ok(
      html.includes('href="/software-pos/cierre-de-caja/"'),
      `${inbound} missing inbound link to /software-pos/cierre-de-caja/`,
    );
  }
});
