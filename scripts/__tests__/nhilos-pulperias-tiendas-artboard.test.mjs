import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const DESIGN = path.join(ROOT, "design/nhilos-web-foundation");
const PAGE = path.join(DESIGN, "16-pulperias-tiendas.html");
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

test("G01: single H1 with pulperías y tiendas keyword, H2s in order, title <= 60, meta <= 155, canonical apex", () => {
  const h1s = [...src.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => norm(m[1]));
  assert.equal(h1s.length, 1);
  assert.equal(h1s[0], "Software POS para pulperías y tiendas en Nicaragua");

  const h2s = [...src.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => norm(m[1]));
  assert.deepEqual(h2s, [
    "Pulperías, minisúpers y tiendas de mostrador",
    "Cobro rápido en córdobas y dólares con vuelto exacto",
    "Control de stock, Kardex y arqueo ciego por turno",
    "Sigue cobrando en mostrador cuando se cae el internet",
    "Facturación DT 09-2007 y planes a tu medida",
    "Preguntas frecuentes",
    "Agenda una demo guiada de 20 minutos por llamada",
  ]);

  const title = src.match(/<title>([^<]+)<\/title>/)?.[1] ?? "";
  assert.ok(title.length > 0 && title.length <= 60, `title too long: ${title.length}`);
  const desc = src.match(/<meta name="description" content="([^"]+)"/)?.[1] ?? "";
  assert.ok(desc.length > 0 && desc.length <= 155, `meta description too long: ${desc.length}`);
  const canonical = src.match(/<link rel="canonical" href="([^"]+)"/)?.[1] ?? "";
  assert.equal(canonical, "https://nhilospos.com/software-pos/pulperias-y-tiendas/");
});

test("G02: FAQPage JSON-LD == visible FAQ 100% parity + GEO Rule 1 (NHILOS POS + Nicaragua)", () => {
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

test("G03: forbidden claims guard (R8, DT 09-2007, no free/ticketera/fiados/ESC-POS/KDS)", () => {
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
    "fiados",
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
  if (lower.includes("factura electrónica") || lower.includes("facturación electrónica")) {
    assert.ok(
      lower.includes("no factura electrónica"),
      "factura electrónica may only appear as explicit clarification",
    );
  }
});

test("G04: CTAs (/demo/ + WhatsApp +505 8194 8526 utm_medium=pulperias-y-tiendas), registration & inbound links", () => {
  assert.ok(src.includes('href="/demo/"'));
  assert.ok(src.includes('href="https://wa.me/50581948526?utm_medium=pulperias-y-tiendas"'));
  assert.ok(src.includes("+505 8194 8526"));
  assert.ok(src.includes("20 minutos"));

  const buildSrc = fs.readFileSync(BUILD, "utf8");
  assert.ok(buildSrc.includes('"16-pulperias-tiendas.html"'));
  assert.ok(buildSrc.includes('"/software-pos/pulperias-y-tiendas/"'));

  const designJson = JSON.parse(fs.readFileSync(DESIGN_JSON, "utf8"));
  assert.ok(designJson.artboards.some((a) => a.file === "16-pulperias-tiendas.html"));

  for (const inbound of ["05-home-geo.html", "06-software-pos.html"]) {
    const html = fs.readFileSync(path.join(DESIGN, inbound), "utf8");
    assert.ok(
      html.includes('href="/software-pos/pulperias-y-tiendas/"'),
      `${inbound} missing inbound link to /software-pos/pulperias-y-tiendas/`,
    );
  }
});
