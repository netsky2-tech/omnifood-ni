import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const GA4_ID = "G-12P5HTE1RE";
const CLARITY_ID = "1019xt57f65";
const INLINE_GTAG = `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag("js",new Date());gtag("config","${GA4_ID}");`;
const INLINE_CLARITY = `(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${CLARITY_ID}");`;

test("dist pages load canonical GA4 gtag.js, config, and Microsoft Clarity", () => {
  for (const rel of ["dist/nhilos-web/index.html", "dist/nhilos-web/demo/index.html"]) {
    const html = readFileSync(path.join(ROOT, rel), "utf8");
    assert.ok(
      html.includes(`https://www.googletagmanager.com/gtag/js?id=${GA4_ID}`),
      `${rel} missing gtag/js loader for ${GA4_ID}`,
    );
    assert.ok(
      html.includes(`gtag("config","${GA4_ID}")`),
      `${rel} missing gtag config call for ${GA4_ID}`,
    );
    assert.ok(
      html.includes('https://www.clarity.ms/tag/') && html.includes(`"${CLARITY_ID}"`),
      `${rel} missing Microsoft Clarity snippet for ${CLARITY_ID}`,
    );
  }
});

test("dist _headers CSP allows GA4 and Clarity origins and inline hashes without unsafe-inline", () => {
  const headers = readFileSync(path.join(ROOT, "dist/nhilos-web/_headers"), "utf8");
  const expectedGtagHash = `'sha256-${createHash("sha256").update(INLINE_GTAG, "utf8").digest("base64")}'`;
  const expectedClarityHash = `'sha256-${createHash("sha256").update(INLINE_CLARITY, "utf8").digest("base64")}'`;
  const scriptSrc = headers.match(/script-src ([^;]+);/)?.[1] || "";
  assert.ok(scriptSrc.includes("https://www.googletagmanager.com"), "script-src must allow googletagmanager.com");
  assert.ok(scriptSrc.includes("https://www.clarity.ms"), "script-src must allow www.clarity.ms");
  assert.ok(scriptSrc.includes("https://scripts.clarity.ms"), "script-src must allow scripts.clarity.ms");
  assert.ok(scriptSrc.includes(expectedGtagHash), `script-src must include ${expectedGtagHash}`);
  assert.ok(scriptSrc.includes(expectedClarityHash), `script-src must include ${expectedClarityHash}`);
  assert.ok(!scriptSrc.includes("'unsafe-inline'"), "script-src must not use unsafe-inline");
  assert.ok(
    headers.includes("connect-src 'self' https://*.google-analytics.com https://*.analytics.google.com https://*.googletagmanager.com https://*.clarity.ms https://c.bing.com"),
    "connect-src must allow GA4 and Clarity origins",
  );
  assert.ok(
    headers.includes("img-src 'self' data: https://*.google-analytics.com https://*.googletagmanager.com https://*.clarity.ms https://c.bing.com"),
    "img-src must allow GA4 and Clarity origins",
  );
});

test("site.js forwards conversion events to gtag without page_view duplication or PII", () => {
  const siteJs = readFileSync(path.join(ROOT, "design/nhilos-web-foundation/assets/site.js"), "utf8");
  const gtagIdx = siteJs.indexOf("window.gtag('event', eventType,");
  assert.ok(gtagIdx > -1, "site.js must forward events via window.gtag('event', eventType, ...)");
  const gtagBlock = siteJs.slice(Math.max(0, gtagIdx - 120), gtagIdx + 300);
  assert.ok(gtagBlock.includes("eventType !== 'page_view'"), "must skip page_view to avoid double-counting");
  assert.ok(gtagBlock.includes("transport_type: 'beacon'"), "must send GA4 events with beacon transport");
  assert.ok(gtagBlock.includes("data_event: dataEvent || ''"), "must forward data_event attribute");
  for (const pii of ["contactName", "contactPhone", "contactEmail", "businessName"]) {
    assert.ok(!gtagBlock.includes(pii), `gtag payload must never include PII field ${pii}`);
  }
  assert.ok(siteJs.includes("trackEvent('demo_form_submit', 'nhilosDemoForm', 'demo_form_submit');"));
  assert.ok(siteJs.includes("trackEvent('whatsapp_click', label || 'whatsapp', dataEvent);"));
  assert.ok(siteJs.includes("trackEvent('demo_cta_click', label || href, dataEvent);"));
});
