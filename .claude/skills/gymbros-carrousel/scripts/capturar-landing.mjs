// Captura secciones de la landing de GymBrOS en 1080×1350, agrandadas para que se lean en el celular.
// Uso (desde la raíz del repo):
//   node .claude/skills/gymbros-carrousel/scripts/capturar-landing.mjs <carpeta-salida> [nombre ...]
//   node .claude/skills/gymbros-carrousel/scripts/capturar-landing.mjs --texto   (imprime el texto de la landing)
// URL=...        landing completa (por defecto staging, que no tiene "Muy pronto")
// PRONTO_URL=... página "Muy pronto" (por defecto www, mientras no se lance)
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const URL = process.env.URL || 'https://staging.gymbros.ar/';
const PRONTO_URL = process.env.PRONTO_URL || 'https://www.gymbros.ar/';
const P = ['TU GIMNASIO, EN ORDEN', 'SIN COMISIONES'];

// Cada pieza: textos que identifican las secciones que van juntas (se comparan en mayúsculas y con
// los espacios normalizados) y opciones: slide = foto del slider, items = tarjetas que quedan,
// hide = selectores a ocultar, pronto = captura de la pantalla "Muy pronto".
const SHOTS = [
  ['01-portada-1', P, { slide: 0 }],
  ['02-portada-2', P, { slide: 1 }],
  ['03-portada-3', P, { slide: 2 }],
  ['04-portada-4', P, { slide: 3 }],
  ['05-funciones-1', ['TODO LO DE LA RECEPCIÓN'], { items: [0, 1, 2, 3] }],
  ['06-funciones-2', ['TODO LO DE LA RECEPCIÓN'], { items: [4, 5, 6, 7] }],
  ['07-vos-cobras', ['NOSOTROS LLEVAMOS']],
  ['08-carnet-texto', ['SU CARNET'], { hide: ['[class*="aspect-"]', '#socios > div:last-child'] }],
  ['08b-carnet', ['SU CARNET'], { hide: ['#socios > div:first-child'] }],
  ['09-como-funciona', ['ARRANCÁS EN UNA TARDE']],
  ['10-precios-1', ['UN PLAN PARA CADA TAMAÑO'], { items: [0, 1] }],
  ['11-precios-2', ['UN PLAN PARA CADA TAMAÑO'], { items: [2, 3] }],
  ['12-seguridad', ['DATOS CIFRADOS']],
  ['13-cierre', ['ORDENÁ TU GIMNASIO HOY']],
  ['muy-pronto-1', null, { pronto: true, slide: 0 }],
  ['muy-pronto-2', null, { pronto: true, slide: 1 }],
  ['muy-pronto-3', null, { pronto: true, slide: 2 }],
  ['muy-pronto-4', null, { pronto: true, slide: 3 }],
];

// "Muy pronto" para redes: sin legales, con margen y textos chicos agrandados.
const PRONTO_CSS = `
  footer { display: none !important; }
  header, main { padding-left: 64px !important; padding-right: 64px !important; }
  main { padding-bottom: 90px !important; }
  main > p:first-child { font-size: 22px !important; padding: 10px 24px !important; color: #fff !important; border-color: rgba(255,255,255,.45) !important; margin-bottom: 28px !important; }
  main > p:first-child > span { width: 12px !important; height: 12px !important; animation: none !important; }
  main > p:last-child { font-size: 34px !important; line-height: 1.35 !important; max-width: 900px !important; color: #fff !important; margin-top: 32px !important; text-shadow: 0 1px 12px rgba(0,0,0,.6); }
  header img { height: 44px !important; }
  header { padding-top: 48px !important; }`;

let chromium;
try {
  ({ chromium } = createRequire(join(process.cwd(), 'package.json'))('@playwright/test'));
} catch {
  console.error('No encontré Playwright: corré el script desde la raíz del repo de GymBrOS (después de pnpm install).');
  process.exit(1);
}
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };
const browser = await chromium.launch();

if (process.argv[2] === '--texto') {
  const p = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await p.goto(URL, { waitUntil: 'load', timeout: 60000 });
  console.log(await p.evaluate(() => document.body.innerText));
  await browser.close();
  process.exit(0);
}

const [outArg, ...only] = process.argv.slice(2);
if (!outArg) {
  console.error('Uso: node capturar-landing.mjs <carpeta-salida> [nombre ...]  |  --texto');
  process.exit(1);
}
const out = resolve(outArg);
mkdirSync(out, { recursive: true });

// Espera a que la foto del slider esté bajada y decodificada: si no, sale el fondo negro.
const waitSlide = (page, i) => page.waitForFunction(async (i) => {
  const img = document.querySelectorAll('.hero-slide')[i];
  if (!img) return true;
  img.loading = 'eager';
  if (!img.complete || !img.naturalWidth) return false;
  await img.decode().catch(() => {});
  return true;
}, i, { timeout: 30000 });

const showSlide = (page, i) => page.evaluate((i) => {
  document.querySelectorAll('.hero-slide').forEach((el, j) => { el.style.animation = 'none'; el.style.opacity = j === i ? '1' : '0'; el.loading = 'eager'; });
}, i);

let warnings = 0;
for (const [name, keys, opt = {}] of SHOTS.filter(([n]) => !only.length || only.includes(n))) {
  const file = join(out, `${name}.png`);

  if (opt.pronto) {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1350 } });
    await page.goto(PRONTO_URL, { waitUntil: 'load', timeout: 60000 });
    if (!/muy pronto/i.test(await page.title())) {
      console.log(`${name}: salteada, ${PRONTO_URL} ya no muestra "Muy pronto"`);
      await page.close();
      continue;
    }
    await page.addStyleTag({ content: PRONTO_CSS });
    await showSlide(page, opt.slide);
    await waitSlide(page, opt.slide);
    await page.waitForTimeout(1200);
    await page.screenshot({ path: file });
    await page.close();
  } else {
    // Escala alta = letra grande. Ancho múltiplo de 4 para que el alto dé 1350 exacto.
    let saved = false;
    for (let k = 18; k >= 7 && !saved; k--) {
      const W = Math.round(1080 / (k / 10) / 4) * 4;
      const H = W * 1.25;
      const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1080 / W });
      await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
      const h = await page.evaluate(({ keys, opt }) => {
        const norm = (t) => (t || '').replace(/\s+/g, ' ').toUpperCase();
        const wrap = [...document.body.children].find((e) => e.querySelector('#funciones'));
        if (!wrap) return -1;
        const kids = [...wrap.children];
        const keep = kids.filter((e) => e.tagName !== 'HEADER' && keys.some((k) => norm(e.innerText).includes(k)));
        if (!keep.length) return -1;
        kids.forEach((e) => { if (!keep.includes(e)) e.style.display = 'none'; });
        document.querySelectorAll('a[aria-label*="WhatsApp"]').forEach((e) => (e.style.display = 'none'));
        (opt.hide || []).forEach((q) => keep.forEach((e) => e.querySelectorAll(q).forEach((x) => (x.style.display = 'none'))));
        // Solo la grilla de tarjetas, no las listas que hay adentro de cada tarjeta.
        if (opt.items) keep.forEach((e) => [...e.querySelectorAll('ul > li, ol > li')].filter((li) => !li.parentElement.closest('li'))
          .forEach((li, j) => { if (!opt.items.includes(j)) li.style.display = 'none'; }));
        const bg = getComputedStyle(keep[0]).backgroundColor;
        const full = keep.length === 1 && bg !== 'rgba(0, 0, 0, 0)';
        Object.assign(wrap.style, { minHeight: '100vh', justifyContent: 'center', background: full ? bg : '' });
        if (opt.slide !== undefined) {
          // La portada llena lo que deja la franja lima, así no limita la escala.
          const strip = keep.find((e) => e.tagName !== 'SECTION');
          keep[0].style.minHeight = `${innerHeight - (strip ? strip.getBoundingClientRect().height : 0)}px`;
          return innerHeight - 40;
        }
        keep.forEach((e) => { e.style.minHeight = 'auto'; });
        return keep.reduce((a, e) => a + e.getBoundingClientRect().height, 0);
      }, { keys, opt });
      if (h < 0) { await page.close(); throw new Error(`${name}: no encontré la sección ("${keys.join('", "')}"). ¿Cambió el texto de la landing?`); }
      if (h > H - 20 && k > 7) { await page.close(); continue; }
      if (opt.slide !== undefined) { await showSlide(page, opt.slide); await waitSlide(page, opt.slide); }
      await page.evaluate(async () => Promise.all([...document.images].filter((i) => i.offsetParent).map((i) => i.decode().catch(() => {}))));
      await page.waitForTimeout(1200);
      await page.screenshot({ path: file });
      await page.close();
      saved = true;
      if (h > H - 20) { warnings++; console.log(`${name}: ⚠ no entra ni a la escala más chica; partila en dos piezas (opción items).`); }
    }
  }

  const [w, h] = pngSize(file);
  const ok = w === 1080 && h === 1350;
  if (!ok) warnings++;
  console.log(`${name}.png ${ok ? 'ok' : `⚠ ${w}×${h}, tiene que ser 1080×1350`}`);
}
await browser.close();
console.log(warnings ? `\n${warnings} aviso(s): revisalos antes de entregar.` : '\nSin avisos. Mirá las imágenes antes de entregar.');
process.exitCode = warnings ? 2 : 0;
