// Regression guards for the /privacidad/ and /terminos/ legal pages (#1032).
// Run: node --test scripts/__tests__/nhilos-legal-pages.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const DESIGN = path.join(ROOT, "design/nhilos-web-foundation");
const DIST = path.join(ROOT, "dist/nhilos-web");
const SITE_CSS = path.join(DESIGN, "assets/site.css");

const LEGAL_SPECS = [
  {
    file: "14-privacidad.html",
    out: "privacidad/index.html",
    url: "/privacidad/",
    canonical: "https://nhilospos.com/privacidad/",
    title: "Política de Privacidad | NHILOS POS",
  },
  {
    file: "15-terminos.html",
    out: "terminos/index.html",
    url: "/terminos/",
    canonical: "https://nhilospos.com/terminos/",
    title: "Términos de Servicio | NHILOS POS",
  },
];

test("legal pages exist, have valid meta/canonical, defined tokens, zero em-dashes, and zero voseo", () => {
  const css = fs.readFileSync(SITE_CSS, "utf8");
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));

  for (const spec of LEGAL_SPECS) {
    const src = fs.readFileSync(path.join(DESIGN, spec.file), "utf8");
    const title = src.match(/<title>([^<]+)<\/title>/)?.[1];
    const desc = src.match(/<meta name="description" content="([^"]+)">/)?.[1];
    const canonical = src.match(/<link rel="canonical" href="([^"]+)">/)?.[1];

    assert.equal(title, spec.title, `${spec.file} title mismatch`);
    assert.ok(title.length <= 60, `${spec.file} title > 60`);
    assert.ok(desc && desc.length <= 155, `${spec.file} description > 155`);
    assert.equal(canonical, spec.canonical, `${spec.file} canonical mismatch`);

    const usedTokens = [...new Set([...src.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))];
    const missingTokens = usedTokens.filter((t) => !defined.has(t));
    assert.deepEqual(missingTokens, [], `${spec.file} missing CSS tokens: ${missingTokens.join(", ")}`);

    assert.equal(src.includes("—"), false, `${spec.file} must not contain em-dash`);
    assert.doesNotMatch(src, /\b(vos|tenés|podés|querés|sabés)\b/i, `${spec.file} must not use voseo`);
    assert.doesNotMatch(src, /\bIVA\b/i, `${spec.file} must not mention IVA`);
  }
});

test("legal pages are built into dist/nhilos-web and included in sitemap.xml", () => {
  const sitemap = fs.readFileSync(path.join(DIST, "sitemap.xml"), "utf8");
  for (const spec of LEGAL_SPECS) {
    const builtPath = path.join(DIST, spec.out);
    assert.ok(fs.existsSync(builtPath), `missing built legal page: ${spec.out}`);
    assert.ok(sitemap.includes(`<loc>${spec.canonical}</loc>`), `sitemap.xml missing ${spec.canonical}`);
  }
});
