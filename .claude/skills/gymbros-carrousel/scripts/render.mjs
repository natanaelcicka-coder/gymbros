// Renderiza cada <section class="post"> de un HTML de carrusel a PNG de 1080×1350 y arma _hoja.png.
// Uso (desde la raíz del repo): node .claude/skills/gymbros-carrousel/scripts/render.mjs <carrusel.html> [id ...]
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';

const [htmlArg, ...only] = process.argv.slice(2);
if (!htmlArg) {
  console.error('Uso: node render.mjs <carrusel.html> [id ...]');
  process.exit(1);
}
const html = resolve(htmlArg);
const dir = dirname(html);

let chromium;
try {
  ({ chromium } = createRequire(join(process.cwd(), 'package.json'))('@playwright/test'));
} catch {
  console.error('No encontré Playwright: corré el script desde la raíz del repo de GymBrOS (después de pnpm install).');
  process.exit(1);
}

// Ancho y alto reales del PNG, leídos de su cabecera.
const pngSize = (file) => { const b = readFileSync(file); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 1500 } });
await page.goto(pathToFileURL(html).href);
await page.evaluate(async () => {
  await document.fonts.ready;
  await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
});

const warnings = [];
const missing = await page.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.getAttribute('src')));
missing.forEach((src) => warnings.push(`FALTA FOTO/LOGO: ${src} (¿el HTML está dos carpetas adentro del repo?)`));
if (!(await page.evaluate(() => document.fonts.check('900 40px Novaform'))))
  warnings.push('FALTA FUENTE: Novaform no cargó; revisá las rutas @font-face.');

const done = [];
for (const el of await page.$$('section.post')) {
  const id = await el.getAttribute('id');
  if (!id || (only.length && !only.includes(id))) continue;
  const issues = await el.evaluate((s) => {
    const r = s.getBoundingClientRect();
    const out = [];
    const nodes = [...s.querySelectorAll('*')].filter((c) => !c.closest('.photo') && c.getClientRects().length);
    // Lo que se sale del lienzo se corta en Instagram.
    const over = nodes.filter((c) => { const q = c.getBoundingClientRect(); return q.bottom > r.bottom + 1 || q.right > r.right + 1 || q.top < r.top - 1 || q.left < r.left - 1; });
    if (over.length) out.push(`SE SALE DEL CUADRO: "${(over[0].innerText || over[0].tagName).trim().slice(0, 40)}"`);
    // A un tercio de tamaño en el celular, menos de 24 px no se lee.
    const small = nodes.filter((c) => [...c.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(c).fontSize) < 24);
    if (small.length) out.push(`LETRA CHICA (<24 px): "${small[0].innerText.trim().slice(0, 40)}"`);
    if (/\bCODIGO\b|dd\/mm/i.test(s.innerText)) out.push('PLANTILLA SIN COMPLETAR: quedó "CODIGO" o "dd/mm"; poné el dato real o sacalo.');
    return out;
  });
  const file = join(dir, `${id}.png`);
  await el.screenshot({ path: file });
  const [w, h] = pngSize(file);
  if (w !== 1080 || h !== 1350) issues.push(`TAMAÑO ${w}×${h}: tiene que ser 1080×1350`);
  issues.forEach((i) => warnings.push(`${id}: ${i}`));
  console.log(`${id}.png ${issues.length ? '⚠ ' + issues.join(' · ') : 'ok'}`);
  done.push(file);
}

// Hoja de contacto: todas las slides en miniatura, en orden.
if (done.length) {
  const cols = Math.min(4, done.length);
  const sheetHtml = join(dir, '_hoja.tmp.html');
  writeFileSync(sheetHtml, `<body style="margin:0;background:#fff"><div style="display:grid;grid-template-columns:repeat(${cols},270px);gap:6px;padding:6px">${done
    .map((f) => `<figure style="margin:0;font:14px sans-serif"><img src="${pathToFileURL(f).href}" style="width:270px;height:338px;display:block"><figcaption>${f.split(/[\\/]/).pop()}</figcaption></figure>`)
    .join('')}</div></body>`);
  const sheet = await browser.newPage({ viewport: { width: cols * 276 + 6, height: 400 } });
  await sheet.goto(pathToFileURL(sheetHtml).href);
  await sheet.evaluate(async () => Promise.all([...document.images].map((i) => i.decode())));
  await sheet.screenshot({ path: join(dir, '_hoja.png'), fullPage: true });
  unlinkSync(sheetHtml);
  console.log('_hoja.png ok');
}
await browser.close();

if (!done.length) console.log('No rendericé nada: ¿los ids existen y las secciones tienen class="post"?');
console.log(warnings.length ? `\n${warnings.length} AVISO(S):\n- ${warnings.join('\n- ')}` : '\nSin avisos.');
process.exitCode = warnings.length ? 2 : 0;
