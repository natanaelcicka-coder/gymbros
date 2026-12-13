// Datos de prueba SOLO para Supabase local (lo llama probar-local.ps1 -ConDatos).
// Crea una cuenta con segundo factor que es dueña de tres gimnasios en una cadena, con planes, socios y pagos,
// y además superadmin para entrar a la Admin. Guarda el acceso en .demo-local.json (no va a git).
//
//   node --conditions=react-server tools/dev/datos-demo.mjs <URL> <PUBLISHABLE_KEY> <SECRET_KEY>  → crea los datos
//   node --conditions=react-server tools/dev/datos-demo.mjs codigo   → el código de 6 números de ahora
import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
// Necesita node --conditions=react-server (por 'server-only') y las claves FIELD_ENC_* en el entorno.
import { encryptField, protectPhone } from '@gymbros/crypto';

const FILE = new URL('../../.demo-local.json', import.meta.url);

function totp(secretB32) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secretB32.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

if (process.argv[2] === 'codigo') {
  const { totpSecret } = JSON.parse(readFileSync(FILE, 'utf8'));
  console.log(`Código de ahora: ${totp(totpSecret)} (cambia cada 30 segundos)`);
  process.exit(0);
}

const [url, publishable, secret] = process.argv.slice(2);
if (!url?.startsWith('http://127.0.0.1') && !url?.startsWith('http://localhost')) {
  throw new Error('Solo para Supabase local.');
}

const stamp = Date.now().toString(36);
const email = `demo-${stamp}@gymbros.test`;
const password = randomBytes(9).toString('base64url');

const admin = createClient(url, secret, { auth: { persistSession: false } });
const { data: created, error: createError } = await admin.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
if (createError) throw createError;

const sb = createClient(url, publishable, { auth: { persistSession: false } });
const { error: signInError } = await sb.auth.signInWithPassword({ email, password });
if (signInError) throw signInError;
const { data: enroll, error: enrollError } = await sb.auth.mfa.enroll({ factorType: 'totp' });
if (enrollError) throw enrollError;
const { error: verifyError } = await sb.auth.mfa.challengeAndVerify({
  factorId: enroll.id,
  code: totp(enroll.totp.secret),
});
if (verifyError) throw verifyError;

const rpc = async (name, args) => {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data;
};
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

await rpc('upsert_my_profile', {
  p_display_name: 'Dueño Demo',
  p_adult_declared: true,
  p_terms_version: '1',
  p_privacy_version: '1',
});

// Superadmin para la Admin (con la secret key: platform_staff no tiene RPC de alta, la gestiona la base).
// Va antes de los gimnasios: hace falta para pasarlos de plan con admin_change_gym_plan.
const { error: staffError } = await admin
  .from('platform_staff')
  .insert({ user_id: created.user.id, role: 'superadmin' });
if (staffError) throw staffError;

// Un gimnasio con dos planes, socios y pagos; uno de cada tres socios queda debiendo.
async function seedGym(name, slug, people) {
  const gymId = await rpc('create_gym', { p_name: name, p_slug: slug, p_branch_name: 'Central' });
  const plan = (planName, months, amount) =>
    rpc('create_gym_plan', {
      p_gym_id: gymId,
      p_name: planName,
      p_description: null,
      p_period_unit: 'month',
      p_period_count: months,
      p_billing_anchor: 'start_date',
      p_fixed_day: null,
      p_amount: amount,
      p_valid_from: daysAgo(60),
    });
  const mensual = await plan('Pase libre mensual', 1, 35000);
  await plan('Trimestral', 3, 95000);

  for (const [i, person] of people.entries()) {
    // Teléfono cifrado igual que en la app (claves de apps/app/.env.local), así "Ver teléfono completo" anda.
    const phone = protectPhone(`11 5555 ${String(100 + i).padStart(4, '0')}`);
    const { gym_member_id } = await rpc('create_gym_member', {
      p_gym_id: gymId,
      p_display_name: person,
      p_phone_encrypted: phone.encrypted,
      p_phone_hmac: phone.hmac,
      p_phone_hint: phone.hint,
    });
    // Altas escalonadas en el último mes (la RPC acepta hasta 31 días atrás).
    await rpc('create_membership', {
      p_gym_id: gymId,
      p_gym_member_id: gym_member_id,
      p_plan_id: mensual,
      p_start_date: daysAgo(3 + i * 4),
    });
    if (i % 3 !== 2) {
      await rpc('register_payment', {
        p_gym_id: gymId,
        p_gym_member_id: gym_member_id,
        p_amount: 35000,
        p_method: i % 2 ? 'transfer' : 'cash',
        p_paid_at: new Date().toISOString(),
        p_idempotency_key: randomUUID(),
      });
    }
  }
  return gymId;
}
// Un solo gimnasio Free por dueño: cada uno pasa a un plan pago antes de crear el siguiente.
const setPlan = (gymId, planCode) =>
  rpc('admin_change_gym_plan', { p_gym_id: gymId, p_plan_code: planCode, p_reason: 'Datos de prueba locales' });

const people = [
  'Martina Gómez',
  'Lucas Fernández',
  'Sofía Rodríguez',
  'Mateo López',
  'Valentina Díaz',
  'Benjamín Pérez',
  'Camila Romero',
  'Thiago Sosa',
];
const gymId = await seedGym('Iron Club Palermo', `iron-${stamp}`, people);
await setPlan(gymId, 'max'); // el plan del primero es el que habilita la cadena
const belgrano = await seedGym('Iron Club Belgrano', `iron-belgrano-${stamp}`, [
  'Joaquín Torres',
  'Julieta Álvarez',
  'Santiago Ruiz',
  'Lucía Benítez',
  'Facundo Acosta',
]);
await setPlan(belgrano, 'plus');
const caballito = await seedGym('Iron Club Caballito', `iron-caballito-${stamp}`, [
  'Agustina Medina',
  'Tomás Herrera',
  'Emilia Castro',
  'Nicolás Ríos',
]);
await setPlan(caballito, 'estandar');

const chainId = await rpc('create_chain', { p_gym_id: gymId, p_name: 'Iron Club' });
await rpc('add_own_gym_to_chain', { p_chain_id: chainId, p_gym_id: belgrano });
await rpc('add_own_gym_to_chain', { p_chain_id: chainId, p_gym_id: caballito });

// Mi progreso: figura, consentimiento y 4 mediciones viejas. La última tiene más de un mes, así se ven la evolución
// y el cartel de "ya toca medirte". Mismo JSON y mismo propósito que la app (03 §5.14); la versión 1 del payload y
// del consentimiento van a mano porque @gymbros/core no se puede importar desde un .mjs suelto.
// Adelante del JSON va el id del dueño, como en sealBodyPayload (apps/app/src/server/body.ts): sin eso la app no la muestra.
// El sexo también va cifrado, con el dueño adelante (setMyBodySex en apps/app/src/server/body.ts).
await rpc('set_my_body_sex', { p_sex_encrypted: encryptField(`${created.user.id}:male`, 'body_sex') });
await rpc('give_my_body_consent', { p_version: 1 });
// "shape" son los ajustes de forma del maniquí: las cuatro zonas con sus dos niveles enteros de -2 a 2, o nada
// (si falta una zona o un nivel, la app la toma como neutra), y adentro "extras" ("Más partes": glúteos, cadera,
// pantorrillas y busto, un entero de -2 a 2 cada uno; sin el bloque valen 0, y en la figura masculina el busto va en
// 0). La primera y la última la llevan: la comparación inicial contra actual muestra cada medición con su forma.
const shape = (changes) => ({
  chest: { muscle: 0, fat: 0 },
  abdomen: { muscle: 0, fat: 0 },
  arms: { muscle: 0, fat: 0 },
  legs: { muscle: 0, fat: 0 },
  ...changes,
});
const progress = [
  { weight: 86, waist: 97, chest: 101, arm: 33, shape: shape({ abdomen: { muscle: -1, fat: 2 } }) },
  { weight: 84.2, waist: 94.5, chest: 101.5, arm: 33.5 },
  { weight: 82.5, waist: 92, chest: 102, arm: 34 },
  {
    weight: 81,
    waist: 90,
    chest: 103,
    arm: 34.5,
    shape: shape({
      chest: { muscle: 1, fat: 0 },
      abdomen: { muscle: 0, fat: 1 },
      arms: { muscle: 2, fat: -1 },
      extras: { glutes: 1, hips: 0, calves: 1, bust: 0 },
    }),
  },
];
for (const [i, measures] of progress.entries()) {
  await rpc('log_my_body_measurement', {
    p_payload_encrypted: encryptField(
      `${created.user.id}:${JSON.stringify({ v: 1, height: 176, neck: 39, back: 120, ...measures })}`,
      'body_measurement',
    ),
    p_measured_on: daysAgo(130 - i * 30),
  });
}

writeFileSync(FILE, JSON.stringify({ email, password, totpSecret: enroll.totp.secret, gym: `iron-${stamp}` }, null, 2));
console.log(`
  Cuenta de prueba (solo en tu máquina):
    Email:       ${email}
    Contraseña:  ${password}
    Clave para tu app de autenticación (Google Authenticator, etc.): ${enroll.totp.secret}
    Código de ahora: ${totp(enroll.totp.secret)}  → otro cuando quieras: probar-local.cmd -Codigo
  Cadena "Iron Club" con tres gimnasios de la misma cuenta: Palermo (Max, ${people.length} socios),
  Belgrano (Plus) y Caballito (Estándar), cada uno con socios y cobros. La cuenta también es superadmin de la Admin
  y tiene 4 mediciones cargadas en Mi progreso.
  Esto queda guardado en .demo-local.json.
`);
