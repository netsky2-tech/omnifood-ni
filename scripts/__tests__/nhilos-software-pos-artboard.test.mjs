// Regression guards for the /software-pos/ hub artboard (06-software-pos.html).
// Run: node --test scripts/__tests__/nhilos-software-pos-artboard.test.mjs
// Source of truth: docs/nhilos/web/nhilos_web_page_briefs_v1.0.md §3 (binding) +
// odd/tasks/nhilos-web-software-pos.md (S1-S6).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const ART = path.join(ROOT, "design/nhilos-web-foundation/06-software-pos.html");
const MEDIA = path.join(ROOT, "design/nhilos-web-foundation");
const BUILD = path.join(ROOT, "scripts/build-nhilos-web.mjs");

// Route registry, parsed from the PAGES array of the build script: a route is
// linkable exactly when it ships there. The parse is guarded (exactly nine
// routes) so a broken regex cannot silently empty the allowlist below.
const PUBLISHED_ROUTES = (() => {
  const buildSrc = fs.readFileSync(BUILD, "utf8");
  const urls = [...buildSrc.matchAll(/source:\s*(?:"[^"]+"|\bENTRY\b)[\s\S]*?url:\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(urls.length, 11, "the build script must declare exactly 11 published routes");
  return new Set(urls);
})();

const src = fs.readFileSync(ART, "utf8");
const body = src.split("<body>")[1];
const vis = body.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<!--[\s\S]*?-->/g, "");
const txt = (s) => s.replace(/<[^>]+>/g, "").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim();
const ld = JSON.parse(src.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
const faq = ld["@graph"].find((n) => n["@type"] === "FAQPage").mainEntity;
const cells = [...vis.matchAll(/<div class="faq-cell">\s*<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)].map((m) => [txt(m[1]), txt(m[2])]);

// S2 / brief §3.4: H1 exacto, una sola vez
test("S2: single h1 with brief §3.4 text", () => {
  const h1 = [...src.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)];
  assert.equal(h1.length, 1);
  assert.equal(txt(h1[0][1]), "Sistema POS en Nicaragua: el control de tu venta, a la medida de tu negocio");
});

// S2 / brief §3.4: los dos modos se reconocen en la primera pantalla (hero)
test("S2: both operation shapes named in the hero, before the first scroll", () => {
  const hero = src.split('id="inicio"')[1].split("</section>")[0];
  assert.match(txt(hero), /¿Vendes lo que compras\?/i);
  assert.match(txt(hero), /¿Lo que vendes se cocina\?/i);
});

// S2 / brief §3.4: jerarquía H2 completa, verbatim y en orden
test("S2: H2 hierarchy matches brief §3.4 verbatim, in order", () => {
  const expected = [
    "¿De qué tipo es tu negocio? Dos formas de vender, un mismo sistema",
    "¿Qué es un sistema POS y qué hace por tu negocio?",
    "¿Cuánto control necesitas? Elige el nivel, no aceptes uno fijo",
    "Para qué negocios sirve: entra por el tuyo",
    "Las tres preguntas que deciden: sin internet, DGI e inventario",
    "Lo que puedes conocer de tu negocio",
    "Cuatro negocios, de la venta en caja al reporte del dueño",
    "¿Cuánto cuesta un sistema POS en Nicaragua?",
    "¿Necesito equipo especial?",
    "Preguntas frecuentes sobre sistemas POS en Nicaragua",
    "Solicita una demo con datos reales de tu operación",
  ];
  const actual = [...vis.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => txt(m[1]));
  assert.deepEqual(actual, expected);
});

// S2 / brief §3.4: los H3 del hub
test("S2: H3 sub-angles from brief §3.4 are present", () => {
  const h3s = [...vis.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => txt(m[1]));
  for (const h3 of [
    "Vendes lo que compras: reventa y mostrador sin recetas",
    "Lo que se cocina: recetas, insumos y costo por plato",
    "Los dos modos conviven: el caso food park",
    "Qué cambia frente al cuaderno, el Excel o un POS fiscal viejo",
    "Restaurantes de alta rotación",
    "Food parks y food courts",
    "Cafeterías y comercios de mostrador",
    "Operación diaria con facturación: caja, bar y comida rápida",
  ])
    assert.ok(h3s.includes(h3), h3);
});

// S3: claims vetados — cero apariciones en TODO el archivo (incluye comentarios, alt y JSON-LD)
test("S3: zero banned claims anywhere in the source", () => {
  for (const b of [
    "factura electrónica", "facturación electrónica", "cero multas",
    "sistema autorizado por la dgi", "con folio autorizado",
    "nunca pierdes", "100% sincronizado", "solución integral",
    "transformación digital", "ecosistema", "hardware real",
    "kds", "impresión", "impresora", "concurrencia lan",
    "caja compartida", "vista consolidada", "exportación contable",
    "multi-sucursal", "multisucursal",
  ])
    assert.equal((src.toLowerCase().match(new RegExp(b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) || []).length, 0, b);
});

// S4: vocabulario interno y lenguaje de hoja de ruta
test("S4: no internal vocabulary or roadmap language (visible text and JSON-LD)", () => {
  const visible = txt(vis);
  const schema = JSON.stringify(ld);
  const insensitive = ["issue #", "entitlements", "go-live", "golive", "backlog", "sprint", "staging", "hotfix", "habilitan por parte", "puesta en marcha", "próximamente", "roadmap", "en producción", "cuando exista"];
  for (const term of insensitive) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.equal((visible.match(new RegExp(escaped, "gi")) || []).length, 0, `visible copy leaks "${term}"`);
    assert.equal((schema.match(new RegExp(escaped, "gi")) || []).length, 0, `JSON-LD leaks "${term}"`);
  }
  for (const term of ["TODO", "QA", "WIP"]) {
    const word = new RegExp(`\\b${term}\\b`);
    assert.equal((visible.match(word) || []).length, 0, `visible copy leaks "${term}"`);
    assert.equal((schema.match(word) || []).length, 0, `JSON-LD leaks "${term}"`);
  }
});

// S5: paridad GEO — respuestas visibles == schema, celda por celda
test("S5: FAQPage names and texts match visible FAQ cells exactly", () => {
  assert.equal(cells.length, 6);
  assert.equal(faq.length, 6);
  assert.deepEqual(new Set(faq.map((q) => q.name)), new Set(cells.map((c) => c[0])));
  for (const c of cells) {
    const q = faq.find((x) => x.name === c[0]);
    assert.ok(q, q?.name ?? c[0]);
    assert.equal(c[1], q.acceptedAnswer.text.replace(/\s+/g, " ").trim(), q.name);
  }
});

// GEO regla 1: entidad + mercado en la primera frase de cada respuesta visible
test("GEO rule 1: first sentence names NHILOS POS + Nicaragua", () => {
  for (const [q, a] of cells) {
    const first = a.split(/(?<=[.!?])\s/)[0];
    assert.match(first, /NHILOS POS/, q);
    assert.match(first, /Nicaragua/, q);
  }
});

// S5: BreadcrumbList parity con la ruta visible
test("S5: BreadcrumbList names match the visible breadcrumb", () => {
  const bc = ld["@graph"].find((n) => n["@type"] === "BreadcrumbList");
  const nav = vis.split('aria-label="Ruta de navegación"')[1].split("</nav>")[0];
  const visibleNames = bc.itemListElement.map((i) => i.name);
  for (const name of visibleNames) assert.match(txt(nav), new RegExp(name), name);
  assert.equal(bc.itemListElement[0].item, "https://nhilospos.com/");
  assert.equal(bc.itemListElement[1].item, "https://nhilospos.com/software-pos/");
});

// S5 / B3: integridad del schema — Organization visible en el footer, sin offers/ratings
test("S5: Organization contact + socials match visible footer; no offers or ratings", () => {
  const org = ld["@graph"].find((n) => n["@type"] === "Organization");
  assert.equal(org.address, undefined);
  assert.match(vis, /50581948526/);
  assert.match(vis, /\+505 8194 8526/);
  for (const url of org.sameAs) assert.match(vis, new RegExp(url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.equal(/aggregateRating|"review"|"offers"|"price"/.test(JSON.stringify(ld)), false);
});

// Anchors internos resuelven
test("B5: all in-page anchors resolve", () => {
  const ids = new Set([...vis.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
  for (const m of vis.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.has(m[1]), m[1]);
});

// Sin enlaces muertos: toda ruta interna debe existir en el registro del build
// (PUBLISHED_ROUTES); cero hrefs a los hijos del hub que siguen sin publicarse
// (comida-rapida, bares, caja, multisucursal, hardware). La regex sigue siendo la
// guardia que impide enlazar una ruta futura que aún no existe.
test("links: no dead hrefs; hub children are never linked before they exist", () => {
  const allowedInternal = new Set([...PUBLISHED_ROUTES, "/privacidad/", "/terminos/"]);
  for (const m of vis.matchAll(/href="(\/[^"]*)"/g)) assert.ok(allowedInternal.has(m[1]), `unexpected internal href: ${m[1]}`);
  assert.equal(/href="\/software-pos\/(comida-rapida|bares|caja|multisucursal|hardware)\//.test(vis), false, "href to an unpublished hub child");
  const allowedExternal = new Set([
    "https://wa.me/50581948526",
    "https://www.instagram.com/nhilosapp/",
    "https://www.facebook.com/nhilosapp",
    "https://www.tiktok.com/@nhilosapp",
  ]);
  for (const m of vis.matchAll(/href="(https:\/\/[^"]+)"/g)) assert.ok(allowedExternal.has(m[1]), `unexpected external href: ${m[1]}`);
});

// Media: toda captura existe; etiqueta de demostración en cada sección con prueba;
// slots nombrados no simulan footage y nombran un clip real existente
test("C3: published video clips are within the media weight budget (700 KB each)", () => {
  for (const m of vis.matchAll(/<video\b[^>]*src="([^"]+\.mp4)"/g)) {
    const size = fs.statSync(path.join(MEDIA, m[1].replace(/^\//, ""))).size;
    assert.ok(size <= 700 * 1024, `${m[1]} is ${size} bytes, over the 700 KB budget`);
  }
});
test("C3: both real footage slots carry a video (no dashed placeholder remains)", () => {
  const slots = [...src.matchAll(/data-media-slot="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(slots.sort(), ["recetas-descuento-dashboard", "venta-offline-terminal"]);
  for (const slot of slots) {
    const idx = src.indexOf(`data-media-slot="${slot}"`);
    const container = src.slice(idx, src.indexOf("</div>", idx));
    assert.match(container, /<video\b/, `slot ${slot} must contain a real <video>`);
  }
  // El marco punteado y su etiqueta mono eran el estilo del placeholder: no pueden quedar
  // alrededor de footage real.
  assert.equal(src.includes("media-slot p {"), false, "placeholder mono-label styling must be gone");
  assert.equal(/\.media-slot\s*\{[^}]*dashed/.test(src), false, "dashed placeholder frame must be gone");
});
test("C1/C2: video markup is autoplay-free, posterred, and demo-labelled; posters exist", () => {
  for (const m of vis.matchAll(/<video\b[^>]*>/g)) {
    assert.match(m[0], /muted/);
    assert.match(m[0], /playsinline/);
    assert.match(m[0], /preload="none"/);
    assert.match(m[0], /poster="media\//);
    assert.equal(/autoplay/.test(m[0]), false, "no autoplay: site.js owns playback");
    const poster = (m[0].match(/poster="([^"]+)"/) || [])[1];
    assert.ok(fs.existsSync(path.join(MEDIA, poster.replace(/^\//, ""))), poster);
  }
});
test("C1/C2: media exist, videos muted+playsinline, demo label in every proof section", () => {
  for (const m of vis.matchAll(/<(video|img)\b[^>]*src="([^"]+)"[^>]*>/g)) {
    assert.ok(fs.existsSync(path.join(MEDIA, m[2].replace(/^\//, ""))), m[2]);
    if (m[1] === "video") {
      assert.match(m[0], /muted/);
      assert.match(m[0], /playsinline/);
    }
  }
  for (const s of vis.split(/<section\b/).slice(1)) {
    if (/class="capture-frame"|data-media-slot=|<video\b/.test(s)) assert.match(s, /datos de demostración/i);
  }
});
test("media slots: every slot carries an HTML comment naming a real, existing clip", () => {
  const slots = [...src.matchAll(/data-media-slot="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(slots.length >= 1, "at least one marked slot");
  for (const slot of slots) {
    const idx = src.indexOf(`data-media-slot="${slot}"`);
    const from = src.lastIndexOf("<!--", idx);
    const to = src.indexOf("-->", from);
    assert.ok(from !== -1 && to !== -1 && from < idx, `slot ${slot} has no preceding comment`);
    const comment = src.slice(from, to);
    assert.match(comment, /media-slot:/, slot);
    const clip = (comment.match(/media-slot:\s*([\w.\-]+\.mp4)/) || [])[1];
    assert.ok(clip, `slot ${slot} comment must name an intended .mp4 clip`);
    assert.ok(fs.existsSync(path.join(MEDIA, "media", clip)), `intended clip ${clip} must exist in media/`);
    assert.ok(comment.includes("datos de demostración"), slot);
  }
});

// B1b: todo media referenciado existe Y está commiteado. Un asset que vive solo en
// esta máquina renderiza en ninguna otra: el artboard y el deploy quedan de acuerdo
// únicamente porque el archivo está en el disco de quien construyó.
test("B1b: every referenced media file exists on disk and is tracked by git", () => {
  const refs = [...src.matchAll(/(?:src|poster)="(media\/[^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length > 0, "the artboard must reference at least one media file");
  const tracked = new Set(
    execSync("git ls-files design/nhilos-web-foundation/media", { cwd: ROOT, encoding: "utf8" })
      .split("\n")
      .filter(Boolean),
  );
  for (const ref of new Set(refs)) {
    const rel = `design/nhilos-web-foundation/${ref}`;
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${ref} is referenced but missing on disk`);
    assert.ok(tracked.has(rel), `${ref} is referenced but not committed — it would render only on one machine`);
  }
});

// B1c: la página PUBLICADA se mira como la mira el navegador. Una referencia
// relativa en una página hija (/software-pos/) resuelve contra su propia URL: el
// servidor responde su 404 en HTML y el recurso muere en silencio. Así estuvo la
// hoja de estilos del hub servida como text/html, desestilizando la página entera.
test("B1c: the published hub page references its assets from the root, and they exist", () => {
  execSync("node scripts/build-nhilos-web.mjs", { cwd: ROOT, stdio: "pipe" });
  const dist = path.join(ROOT, "dist/nhilos-web");
  const built = fs.readFileSync(path.join(dist, "software-pos/index.html"), "utf8");
  const refs = [...built.matchAll(/\s(?:src|poster|href)="(\/(?:assets|media|fonts)\/[^"]*)"/g)].map((m) => m[1]);
  assert.ok(refs.some((r) => r.endsWith(".css")), "the hub must publish its stylesheet from the domain root");
  for (const ref of new Set(refs)) {
    assert.ok(fs.existsSync(path.join(dist, ref)), `${ref} is requested from the root but not published there`);
  }
  assert.equal(
    /(?:src|poster|href)="(?:assets|media|fonts)\//.test(built),
    false,
    "no relative asset reference may survive in a published page",
  );
});

// B2: meta exacta del brief §3.8
test("B2: title/description match brief §3.8 and canonical is the hub URL", () => {
  assert.equal(src.match(/<title>([^<]+)<\/title>/)[1], "Sistema POS en Nicaragua · NHILOS POS, venta local-first");
  assert.equal(src.match(/<meta name="description" content="([^"]+)">/)[1], "Qué hace un sistema POS en Nicaragua y cómo elegir tu nivel de control: venta sin internet, mecánica DT 09-2007 y modo simple o recetas. NHILOS POS.");
  assert.ok(src.match(/<title>([^<]+)<\/title>/)[1].length <= 60);
  assert.ok(src.match(/<meta name="description" content="([^"]+)">/)[1].length <= 155);
  assert.equal(src.match(/<link rel="canonical" href="([^"]+)">/)[1], "https://nhilospos.com/software-pos/");
});

// B7: cero em-dashes
test("B7: zero em-dashes in visible copy and JSON-LD", () => {
  assert.equal(vis.includes("—"), false);
  assert.equal(JSON.stringify(ld).includes("—"), false);
});

// Interacción nueva: la bifurcación vive UNA vez, en el hero. Sin JS, las preguntas son anclas a
// #formas y la comparación completa queda visible y legible; con JS, el script las asciende a botones
// reales que anuncian estado (aria-pressed) y llevan #formas a la vista respetando reduced-motion.
test("interaction: the fork lives once, in the hero — no-JS anchors to #formas, JS promotes them to stateful buttons", () => {
  // 1. Las píldoras de #formas se eliminaron: un solo lugar para la misma decisión.
  assert.equal(src.includes("mode-switch"), false, "the #formas pills must be removed");
  assert.equal(src.includes("mode-btn"), false, "the #formas pills must be removed");
  // 2. Las dos preguntas del hero son anclas reales a #formas (fallback sin JS), antes de la banda.
  const hero = src.split('id="inicio"')[1].split("</section>")[0];
  const qs = [...hero.matchAll(/<a\b[^>]*class="hero-question"[^>]*>/g)].map((m) => m[0]);
  assert.equal(qs.length, 2, "two hero questions as anchors");
  for (const tag of qs) {
    assert.match(tag, /href="#formas"/, "no-JS fallback: plain anchor to #formas");
    assert.match(tag, /data-mode-target="[ab]"/, "each question carries its operation shape");
  }
  // 3. Fuente estática: nada preseleccionado, las dos columnas completas.
  const staticBody = body.split("<script")[0];
  assert.equal(/data-mode=/.test(staticBody), false, "no pre-applied mode: both columns visible without JS");
  const bandSec = src.split('id="compareBand"')[1].split("</section>")[0];
  assert.equal((bandSec.match(/class="compare-col"/g) || []).length, 2);
  // 4. El JS asciende las anclas a botones con aria-pressed y el scroll honra prefers-reduced-motion.
  const inlineJs = src.split('<script src="/assets/site.js"></script>')[1] || "";
  assert.match(inlineJs, /aria-pressed/, "state announced via aria-pressed");
  assert.match(inlineJs, /prefers-reduced-motion/, "smooth scroll gated by prefers-reduced-motion");
  assert.match(src, /<noscript>/);
  assert.match(src, /<script src="\/assets\/site\.js"><\/script>/);
});
// Interacción: el conmutador tiene retorno. Elegir la forma activa la deselecciona: el estado
// vive en el contenedor (data-mode="" es el neutro) y el neutro no deja aria-pressed="true".
test("interaction: choosing the active fork option deselects it (neutral state returns)", () => {
  const inlineJs = src.split('<script src="/assets/site.js"></script>')[1] || "";
  assert.match(inlineJs, /getAttribute\('data-mode'\)\s*===\s*target\s*\?\s*''\s*:\s*target/, "re-clicking the active option returns to neutral");
  assert.match(inlineJs, /setMode\(next\)/, "the container holds the state");
  assert.match(inlineJs, /mode !== '' &&/, "neutral state leaves no aria-pressed=true");
  assert.match(inlineJs, /next !== '' && !reduceMotion\.matches/, "no scroll when returning to neutral");
});
// Interacción: el FAQ replica la retícula del home (faq-wrap > faq-cells > faq-cell, sitio.css
// compartido). Estático, legible sin JS; nada de acordeón details/summary.
test("interaction: FAQ replicates the home's bordered faq-cell grid (static, readable with JS off)", () => {
  assert.equal((src.match(/<div class="faq-cell">/g) || []).length, 6);
  assert.match(src, /class="faq-wrap reveal"/);
  assert.match(src, /class="faq-cells stagger"/);
  // El menú ya no usa <details>/<summary>: es un grupo hover/focus (S7-S10,
  // enlazado interno, tercera ronda). La prohibición de acordeón vuelve a aplicar
  // a toda la página, sin exclusiones.
  assert.equal(src.includes("<details"), false, "no accordion: the home's cell grid, not details/summary");
  assert.equal(src.includes("<summary"), false);
});

// C3: WhatsApp oficial
test("C3: every WhatsApp link targets the official number", () => {
  for (const m of vis.matchAll(/wa\.me\/(\d+)/g)) assert.equal(m[1], "50581948526");
});

// C6: sin escombros
test("C6: no duplicated/stray script close tag", () => {
  assert.equal(/<\/script>\s*<\/script>/.test(src), false);
});

// Datos personales
test("no personal names in public copy", () => {
  assert.equal(src.includes("Octavio"), false);
});

// La página está registrada en el build multi-página
test("build: hub registered in PAGES with its canonical url", () => {
  const buildSrc = fs.readFileSync(BUILD, "utf8");
  assert.match(buildSrc, /source: "06-software-pos\.html", out: "software-pos\/index\.html", url: "\/software-pos\/"/);
});

// T9 / S1: fila 01 del libro de rutas — copia a la izquierda, clip a la derecha con ancho
// acotado; la fila es una rejilla de dos columnas y termina donde termina su contenido.
test("T9: ledger row 01 is a two-column split (copy left, bounded clip right)", () => {
  const idx = src.indexOf('data-media-slot="venta-offline-terminal"');
  assert.ok(idx !== -1);
  const rowStart = src.lastIndexOf('<div class="ledger-row">', idx);
  const rowEnd = src.indexOf('class="ledger-num" aria-hidden="true">02', idx);
  const row = src.slice(rowStart, rowEnd);
  assert.match(row, /class="ledger-split"/, "row 01 uses the two-column split");
  const copyAt = row.indexOf('class="ledger-copy"');
  const mediaAt = row.indexOf('class="ledger-media"');
  assert.ok(copyAt !== -1 && mediaAt !== -1 && copyAt < mediaAt, "copy column precedes the media column");
  assert.ok(mediaAt < idx, "the terminal clip lives inside the media column");
  const css = src.split("<style>")[1].split("</style>")[0];
  assert.match(css, /\.ledger-split\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*auto/);
  assert.match(css, /\.ledger-media\s*\{[^}]*justify-self:\s*end/);
  assert.match(css, /@media \(max-width: 900px\)[\s\S]*?\.ledger-split\s*\{[^}]*grid-template-columns:\s*(minmax\(0,\s*1fr\)|1fr)/);
});

// T9 / S1: las dos preguntas de cierre (condiciones de compra) comparten UNA sección de dos
// columnas — costo a un lado, equipo al otro; los ids #cuanto y #equipo sobreviven para la
// espina dorsal y la sección termina donde termina su contenido.
test("T9: cost and equipment questions share one two-column conditions section", () => {
  const cuantoAt = src.indexOf('id="cuanto"');
  assert.ok(cuantoAt !== -1, "#cuanto anchor survives");
  assert.ok(src.includes('id="equipo"'), "#equipo anchor survives");
  const secStart = src.lastIndexOf("<section", cuantoAt);
  const seg = src.slice(secStart, src.indexOf("</section>", cuantoAt));
  assert.equal((seg.match(/<section\b/g) || []).length, 1, "one section, not two stacked half-empty ones");
  assert.match(seg, /id="cuanto-title"/);
  assert.match(seg, /id="equipo-title"/);
  const css = src.split("<style>")[1].split("</style>")[0];
  assert.match(css, /\.conditions-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /@media \(max-width: 900px\)[\s\S]*?\.conditions-grid\s*\{[^}]*grid-template-columns:\s*1fr/);
});

// Guard contra el fallo de la pasada anterior: un token inexistente (--text-heading-lg, hoy
// también --web-border) hace que la regla renderice en silencio a tamaño de cuerpo.
test("T9: every var(--*) token referenced by the page is defined in assets/site.css", () => {
  const css = fs.readFileSync(path.join(ROOT, "design/nhilos-web-foundation/assets/site.css"), "utf8");
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const used = [...new Set([...src.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))];
  const missing = used.filter((t) => !defined.has(t));
  assert.deepEqual(missing, [], `tokens used but not defined in site.css: ${missing.join(", ")}`);
});

// T10 S7 — la voz del sitio. El copy habla de la operación del lector, nunca del
// sitio ni de cómo está organizado ("esta página orienta y reparte" le habla al
// visitante sobre el sitio, no sobre su negocio). La única exención son las
// etiquetas de demostración (demo-tag, hero-proof-note): apparatus de honestidad.
// Y BOM es terminología de ingeniería (Bill of Materials); el avatar dice
// "recetas e insumos". En alt/title sobrevive porque describe la pantalla real
// del producto, que se llama así.
test("S7 voice: el copy no narra el sitio y no usa jerga de ingeniería", () => {
  const spoken = txt(vis.replace(/class="(?:demo-tag|hero-proof-note)"[\s\S]*?<\/(p|figcaption)>/g, ""));
  const banned = [
    /esta página/i, /página dueña/i, /orienta y reparte/i,
    /ya aceptó que necesita/i, /mantenida en un solo lugar/i,
    /respuesta orientativa/i, /enunciada aquí/i,
  ];
  for (const b of banned) assert.doesNotMatch(spoken, b, `narración de sitio: ${b}`);
  assert.doesNotMatch(spoken, /\bBOM\b/);
  assert.doesNotMatch(JSON.stringify(ld), /\bBOM\b/);
});

// T12 / Fix 1 (corrección del fundador, 2026-11-19): la bifurcación del hero se leía como
// texto, no como navegación. Las dos preguntas son controles reales: llevan microcopy de
// affordance encima del par, filas con borde, cursor de puntero, hover y chevrón. La
// conducta (deselección al re-clic, aria-pressed, scroll con reduced-motion, data-mode)
// la fijan las guardias de interacción existentes, que no cambian.
test("T12 fix1: hero fork reads as navigation — affordance label, bordered rows, chevron, pointer", () => {
  const hero = src.split('id="inicio"')[1].split("</section>")[0];
  const label = hero.match(/<p class="hero-fork-label">([^<]+)<\/p>/);
  assert.ok(label, "the fork carries its affordance microcopy line");
  assert.equal(label[1], "Elige cómo vendes:");
  assert.ok(hero.indexOf('class="hero-fork-label"') < hero.indexOf('class="hero-question"'), "microcopy sits above the pair");
  const qs = [...hero.matchAll(/<a\b[^>]*class="hero-question"[\s\S]*?<\/a>/g)];
  assert.equal(qs.length, 2);
  for (const q of qs) assert.match(q[0], /<span class="q-arrow" aria-hidden="true">/, "each row ends in a chevron");
  const css = src.split("<style>")[1].split("</style>")[0];
  const rule = css.match(/\.hero-question\s*\{[^}]*\}/)[0];
  assert.match(rule, /cursor:\s*pointer/, "rows announce clickability");
  assert.match(rule, /border:\s*1px solid/, "rows are bordered interactive surfaces");
  assert.match(rule, /border-radius:/, "rows read as buttons, not list separators");
  assert.match(rule, /background:/, "rows carry a surface, not bare text on canvas");
  assert.match(css, /\.hero-question:hover[^{]*\{/, "hover state exists");
});

// T12 / Fix 2 (corrección del fundador, 2026-11-19): el libro de rutas lee como una familia —
// las tres filas llevan copia + evidencia. Las filas 02 y 03 llevan capturas reales del panel
// (1440x900, sin recorte: dimensiones reales en width/height + aspect-ratio inline, etiqueta
// verbatim). La fila 02 está fijada POR CONTENIDO a la pantalla de Fiscal: el archivo
// dsh_03_historial_comprobantes.webp muestra el resumen de Ventas, no comprobantes — el mismo
// defecto de rótulo falso que la corrección §5 ya sustituyó una vez. Un cambio futuro de vuelta
// a un asset cuyo nombre parece correcto pero cuya pantalla no prueba la afirmación debe fallar
// ruidosamente: por eso la guardia exige el archivo Y el alt con "auditoría de secuencia".
test("T12 fix2: ledger rows 02/03 carry real panel evidence as one family with row 01", () => {
  const nums = [...src.matchAll(/<span class="ledger-num" aria-hidden="true">0(\d)<\/span>/g)].map((m) => m.index);
  assert.equal(nums.length, 3);
  const row = (i) => src.slice(nums[i], nums[i + 1] ?? src.indexOf("</section>", nums[2]));
  assert.match(row(0), /data-media-slot="venta-offline-terminal"/, "row 01 keeps its portrait terminal clip");
  for (const [i, file] of [[1, "dsh_06_fiscal.webp"], [2, "dsh_15_inventario.webp"]]) {
    const r = row(i);
    const imgs = r.match(/<img\b[^>]*>/g) || [];
    const evidence = imgs.find((t) => t.includes(file));
    assert.ok(evidence, `row 0${i + 1} evidence is ${file}`);
    assert.match(evidence, /width="1440" height="900"/, "real dimensions in width/height");
    assert.match(evidence, /aspect-ratio:\s*1440 \/ 900/, "inline aspect-ratio; the capture is shown complete, no crop");
    assert.match(r, /Captura real del panel de administración · datos de demostración/, "verbatim demo label");
    assert.match(r, /class="ledger-split"/, "copy and evidence share the row");
    assert.ok(r.indexOf('class="ledger-copy"') < r.indexOf('class="ledger-media"'), "copy precedes evidence");
    assert.doesNotMatch(r, /pos_11|kds/i, "KDS imagery stays banned (#993)");
  }
  const row2img = (row(1).match(/<img\b[^>]*>/g) || []).find((t) => t.includes("dsh_06_fiscal.webp"));
  assert.ok(row2img, "row 02 uses the Fiscal screen");
  assert.match(row2img, /auditoría de secuencia/i, "row 02 alt must name what the screen actually shows");
});
test("T12 fix2: ledger evidence is never cropped (object-fit: cover stays out of the page CSS)", () => {
  const css = src.split("<style>")[1].split("</style>")[0];
  assert.doesNotMatch(css, /object-fit:\s*cover/);
});

// El IVA del cliente es un dato real de su operación: el módulo fiscal lo calcula,
// la pantalla lo muestra y el alt puede nombrarlo. Lo que no puede existir es una
// afirmación sobre NUESTROS precios — mientras NHILOS no esté inscrita no recauda
// IVA, así que "incluido", "aparte" y "se agrega" son falsos y verificables por el
// comprador. Tampoco "netos": es la misma promesa con otra palabra.
// Alcance: SOLO el IVA de nuestros precios. El IVA del cliente (app, capturas,
// régimen cuota fija o general) es un dato verdadero de su operación y no se toca.
test("S9: la página no afirma nada sobre IVA en sus precios", () => {
  const plain = vis.replace(/<[^>]+>/g, " ");
  assert.equal(/\bIVA\b/.test(plain), false, "el texto visible no puede hablar de IVA");
  const jsonLd = (src.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1] || "";
  assert.equal(/\bIVA\b/.test(jsonLd), false, "el schema no puede hablar de IVA");
  assert.equal(
    /IVA\s+(incluido|aparte)|incluye(?:n)?\s+IVA|\bel\s+IVA\b|más\s+IVA/i.test(src),
    false,
    "ninguna afirmación de IVA sobre precios es verdadera hoy",
  );
  assert.equal(
    /(?:precios?|dólares|USD)\s+netos?\b/i.test(src),
    false,
    "'neto' promete un impuesto que no cobramos",
  );
});

// Voseo guard (site rule, founder): the site writes in tú throughout. A Nicaraguan
// reader hears voseo as somebody else's Spanish, so the whole class is banned, not a
// list of incidents. Same guard as G27 in the restaurant suite. Accented endings only,
// so the noun "cocinas" never trips it.
test("S18-voseo: zero voseo forms in visible copy", () => {
  const plain = txt(vis);
  const voseo = [
    /\bvos\b/i,
    /\btenés\b/i,
    /\bpodés\b/i,
    /\bsabés\b/i,
    /\bquerés\b/i,
    /\bhacés\b/i,
    /\bcocinás\b/i,
    /\bvendés\b/i,
    /\bcobrás\b/i,
    /\bactivás\b/i,
    /\bempezás\b/i,
    /\bcerrás\b/i,
    /\bvenís\b/i,
    /\bpodrías\b/i,
    /\bcalcen\b/i,
    /\bcontanos\b/i,
    /\bdecime\b/i,
    /\bfijate\b/i,
    /\bmirá\b/i,
    /\bverificá\b/i,
    /\barreglá\b/i,
  ];
  for (const re of voseo) {
    assert.ok(!re.test(plain), `voseo form detected: ${re}`);
  }
});

// #1015: operational boundaries vs treasury and accounting
test("G10 (#1015): #fronteras-operativas covers shift cash movements, purchase reception, and excludes AP/banking/P&L", () => {
  const scopeBlock = vis.split('id="fronteras-operativas"')[1].split("</section>")[0];
  const scopeTxt = txt(scopeBlock);
  assert.match(scopeTxt, /Qué resuelve NHILOS en el día a día y dónde termina el sistema/);
  assert.match(scopeTxt, /recepción de mercancía y asiento de facturas de compra/i);
  assert.match(scopeTxt, /retiros, caja chica/i);
  assert.match(scopeTxt, /arqueo y reporte X/i);
  assert.match(scopeTxt, /libros de ventas, cierres Z, anulaciones y notas de crédito/i);
  assert.match(scopeTxt, /cuentas por pagar a proveedores/i);
  assert.match(scopeTxt, /depósitos y cuentas bancarias/i);
  assert.match(scopeTxt, /pago de servicios, planilla/i);
  assert.match(scopeTxt, /estado de resultados \(PyL\) completo/i);
});

// #1031: support hours and weekend critical-only posture in #fronteras-operativas
test("G11 (#1031): #fronteras-operativas states support hours and weekend critical-only posture", () => {
  const scopeTxt = txt(vis.split('id="fronteras-operativas"')[1].split("</section>")[0]);
  assert.match(scopeTxt, /lunes a viernes de 8:00 a\.m\. a 5:00 p\.m\., hora Nicaragua/i);
  assert.match(scopeTxt, /fines de semana solo para incidentes críticos que impidan cobrar en caja/i);
  assert.match(scopeTxt, /sin guardia 24\/7/i);
});

// #1032: data security, backups, and immediate revocation in #seguridad-datos
test("G12 (#1032): #seguridad-datos covers isolation, immediate revocation, daily backups, and DGI immutability", () => {
  const secTxt = txt(vis.split('id="seguridad-datos"')[1].split("</section>")[0]);
  assert.match(secTxt, /Seguridad, respaldos y control de accesos/);
  assert.match(secTxt, /información aislada/i);
  assert.match(secTxt, /desactivar al usuario y revocar de inmediato la sincronización del dispositivo/i);
  assert.match(secTxt, /respaldos diarios programados/i);
  assert.match(secTxt, /sin prometer inmutabilidad certificada ni SLA garantizado/i);
  assert.match(secTxt, /facturas DGI no se borran/i);
});

// #1040: 4 end-to-end use cases from sale to owner report
test("G13 (#1040): #casos-de-uso renders 4 end-to-end profiles labeled as datos de demostración", () => {
  const ucBlock = vis.split('id="casos-de-uso"')[1].split("</section>")[0];
  const cards = [...ucBlock.matchAll(/<article class="usecase-card">([\s\S]*?)<\/article>/g)];
  assert.equal(cards.length, 4, "expected 4 end-to-end use case cards");
  const ucTxt = txt(ucBlock);
  assert.match(ucTxt, /Pulpería o comercio de reventa/i);
  assert.match(ucTxt, /Cafetería/i);
  assert.match(ucTxt, /Restaurante con mesas y mostrador/i);
  assert.match(ucTxt, /Puesto independiente en food park/i);
  assert.match(ucTxt, /datos de demostración/i);
  for (const [, cardHtml] of cards) {
    const steps = [...cardHtml.matchAll(/<span class="usecase-step-idx">/g)];
    assert.equal(steps.length, 4, "each use case must show 4 end-to-end steps");
  }
});

// #1018: reports catalog with real formats, historical comparison, and filter scope
test("G14 (#1018): #catalogo-reportes details export formats, historical period comparison, and single-business filter scope", () => {
  const catBlock = vis.split('id="catalogo-reportes"')[1].split("</div>\n      </div>")[0];
  const catTxt = txt(catBlock);
  assert.match(catTxt, /Catálogo de reportes, formatos y filtros del panel web/);
  assert.match(catTxt, /Excel \(\.xlsx\)/);
  assert.match(catTxt, /CSV/);
  assert.match(catTxt, /PDF/);
  assert.match(catTxt, /Comparación contra período anterior/i);
  assert.match(catTxt, /no consolida varios locales distintos en una sola vista/i);
});

// #1013: cashier performance and anomaly/void audit visibility
test("G15 (#1013): #seguridad-datos and #reportes-reales surface cashier sales and risk-classified anomaly auditing", () => {
  const secTxt = txt(vis.split('id="seguridad-datos"')[1].split("</section>")[0]);
  const repTxt = txt(vis.split('id="reportes-reales"')[1].split("</section>")[0]);
  assert.match(secTxt, /cuánto vendió cada cajero por turno/i);
  assert.match(secTxt, /eventos de riesgo clasificados por severidad/i);
  assert.match(repTxt, /Rendimiento por cajero/i);
  assert.match(repTxt, /Auditoría de operaciones/i);
});

// #1019: roles, granular permissions, and individual PIN login
test("G16 (#1019): #roles-permisos lists 4 product roles, granular permissions, PIN login, and real captures", () => {
  const rbacBlock = vis.split('id="roles-permisos"')[1].split("</section>")[0];
  const rbacTxt = txt(rbacBlock);
  for (const role of ["Propietario", "Gerente", "Cajero", "Mesero"]) {
    assert.match(rbacTxt, new RegExp(`\\b${role}\\b`), `missing role ${role}`);
  }
  assert.match(rbacTxt, /permisos granulares/i);
  assert.match(rbacTxt, /PIN individual/i);
  assert.ok(rbacBlock.includes("media/dsh_17_gestion_usuarios.webp"), "missing dsh_17_gestion_usuarios.webp");
  assert.ok(rbacBlock.includes("media/pos_02_login_pin.webp"), "missing pos_02_login_pin.webp");
});

// #1024: operational Q&A (mobile/PC web, catalog sync, ticket PNG logo, variants, unit-only sales)
test("G17 (#1024): #operacion-cotidiana and #equipo answer mobile/PC web access, catalog sync, ticket PNG logo, variants, and unit-only sales", () => {
  const eqTxt = txt(vis.split('id="equipo"')[1].split("</div>")[0]);
  assert.match(eqTxt, /teléfono o computadora/i);
  assert.match(eqTxt, /terminales táctiles Android/i);

  const opsTxt = txt(vis.split('id="operacion-cotidiana"')[1].split('id="seguridad-datos"')[0]);
  assert.match(opsTxt, /navegador/i);
  assert.match(opsTxt, /teléfono o computadora/i);
  assert.match(opsTxt, /únicamente desde el panel web/i);
  assert.match(opsTxt, /5 minutos/i);
  assert.match(opsTxt, /sin detener ni cerrar los turnos abiertos/i);
  assert.match(opsTxt, /logotipo/i);
  assert.match(opsTxt, /\bPNG\b/);
  assert.match(opsTxt, /ticket térmico/i);
  assert.match(opsTxt, /variantes/i);
  assert.match(opsTxt, /ajuste de precio/i);
  assert.match(opsTxt, /modificadores/i);
  assert.match(opsTxt, /no vende por báscula/i);
  assert.match(opsTxt, /gramos y mililitros/i);
});

// #1025: mixed payment methods, partial returns, X report / multiple shifts, and no-credit boundary
test("G18 (#1025): #fronteras-operativas documents mixed payments, partial returns, multiple shifts, Corte X, and no-credit boundary", () => {
  const scopeTxt = txt(vis.split('id="fronteras-operativas"')[1].split('id="operacion-cotidiana"')[0]);
  assert.match(scopeTxt, /registro de voucher/i);
  assert.match(scopeTxt, /transferencia bancaria o QR/i);
  assert.match(scopeTxt, /pagos combinados/i);
  assert.match(scopeTxt, /desglose por método de pago/i);
  assert.match(scopeTxt, /devoluciones parciales por línea/i);
  assert.match(scopeTxt, /Nota de Crédito autorizada/i);
  assert.match(scopeTxt, /Múltiples turnos al día/i);
  assert.match(scopeTxt, /Lectura Parcial \(Corte X\)[\s\S]*sin cerrar el turno/i);
  assert.match(scopeTxt, /Corte Z/i);
  assert.match(scopeTxt, /Ventas a crédito \(fiado\)/i);
  assert.match(scopeTxt, /abonos sobre saldos pendientes/i);
});
