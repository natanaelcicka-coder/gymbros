// atajo: PGlite 0.4.6 es la última con Postgres 17 (0.5 = PG 18, 0.6 = PG 19), subir cuando Supabase cambie de versión mayor
// Prueba de las migraciones en PGlite (Postgres 17 en WASM): los escenarios del
// paquete de instrucciones + las guardias de seguridad. NO reemplaza a pgTAP sobre
// Supabase local (que necesita Docker): lo complementa donde no hay Docker.
// Uso: pnpm db:check
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { applyMigrations } from "./gen-types.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

const db = new PGlite();
// Las RPC calculan "hoy" en la zona del gimnasio: si la sesión queda en UTC, entre las 21 y las 24
// de Argentina current_date ya es mañana y los escenarios con fechas fallan según la hora.
await db.exec(`set timezone = 'America/Argentina/Buenos_Aires'`);
// Misma lista de migraciones (y mismo salteo de las que PGlite no soporta) que el generador de tipos.
await applyMigrations(db);
await db.exec(readFileSync(join(ROOT, "supabase", "seed.sql"), "utf8"));
console.log("OK   seed.sql");
let pass = 0,
  fail = 0;
const ok = (c, msg) => {
  if (c) {
    pass++;
  } else {
    fail++;
    console.log("  ✗", msg);
  }
};

const U = {
  ownerA: "00000000-0000-0000-0000-00000000000a",
  ownerB: "00000000-0000-0000-0000-00000000000b",
  recA: "00000000-0000-0000-0000-0000000000ca",
  athlete: "00000000-0000-0000-0000-0000000000e1",
  admin: "00000000-0000-0000-0000-0000000000ad",
  stranger: "00000000-0000-0000-0000-0000000000ff",
};
for (const [k, id] of Object.entries(U))
  await db.query(
    `insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())`,
    [id, k + "@x.com"],
  );

// Ejecuta como un usuario (rol authenticated + claims). Con aal2 el TOTP se verificó recién (amr), como
// pasa en la Admin después de pedir el código; `amr` cambia eso para probar private.assert_recent_totp.
async function as(user, aal, sql, params = [], amr = aal === "aal2" ? [{ method: "totp", timestamp: Math.floor(Date.now() / 1000) }] : undefined) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: user, aal, role: "authenticated", amr }),
    ]);
    await tx.query(`set local role authenticated`);
    return tx.query(sql, params);
  });
}
async function err(fn) {
  try {
    await fn();
    return null;
  } catch (e) {
    return e.message;
  }
}
const H = (c) => c.repeat(64);
// Sobre cifrado de prueba con la forma de encryptField: los textos libres del staff llegan cifrados (D13).
const ENC = (text) => `v1:k1:${"A".repeat(16)}:${Buffer.from(text).toString("base64url")}:${"A".repeat(22)}`;

// Perfiles
for (const u of [U.ownerA, U.ownerB, U.recA, U.athlete, U.admin])
  await as(
    u,
    "aal1",
    `select public.upsert_my_profile('Nombre', true, 't1', 'p1')`,
  );
ok(
  (
    await err(() =>
      as(
        U.stranger,
        "aal1",
        `select public.upsert_my_profile('X', false, 't1','p1')`,
      ),
    )
  )?.includes("ADULT_REQUIRED"),
  "adulto requerido",
);

// Sin factor, create_gym anda con aal1 (arranca la gracia). Con un factor verificado → MFA_REQUIRED.
await db.query(
  `insert into auth.mfa_factors(user_id,status) values ($1,'verified')`,
  [U.ownerA],
);
ok(
  (
    await err(() =>
      as(
        U.ownerA,
        "aal1",
        `select public.create_gym('Gym A','gym-a','Central')`,
      ),
    )
  )?.includes("MFA_REQUIRED"),
  "create_gym con factor exige MFA",
);
await db.query(`delete from auth.mfa_factors where user_id = $1`, [U.ownerA]);
// La activación queda registrada aunque se quite el factor: se limpia para que A arranque con su gracia.
await db.query(`delete from public.mfa_activations where user_id = $1`, [U.ownerA]);
const gA = (
  await as(
    U.ownerA,
    "aal2",
    `select public.create_gym('Gym A','gym-a','Central') as id`,
  )
).rows[0].id;
const gB = (
  await as(
    U.ownerB,
    "aal2",
    `select public.create_gym('Gym B','gym-b','Central') as id`,
  )
).rows[0].id;
ok(
  (
    await err(() =>
      as(U.ownerA, "aal2", `select public.create_gym('Gym A2','gym-a2','X')`),
    )
  )?.includes("FREE_PLAN_ALREADY_USED"),
  "un Free por dueño",
);
ok(
  (
    await err(() =>
      as(U.ownerB, "aal2", `select public.create_gym('Gym C','gym-a','X')`),
    )
  )?.match(/SLUG_TAKEN|FREE_PLAN/),
  "slug repetido",
);

const branchA = (
  await db.query(`select id from public.gym_branches where gym_id=$1`, [gA])
).rows[0].id;
const branchB = (
  await db.query(`select id from public.gym_branches where gym_id=$1`, [gB])
).rows[0].id;
// La recepcionista ya pasó los 14 días de gracia del segundo factor: sin aal2 no entra.
await db.query(
  `insert into public.gym_staff(gym_id,user_id,role,created_at) values ($1,$2,'reception',now() - interval '15 days')`,
  [gA, U.recA],
);

// Socios
const m1 = (
  await as(
    U.recA,
    "aal2",
    `select public.create_gym_member($1,'Juan Pérez','v1:k:n:c:t',$2,'1234') as r`,
    [gA, H("a")],
  )
).rows[0].r;
ok(m1.status === "created", "alta socio");
const dup = (
  await as(
    U.recA,
    "aal2",
    `select public.create_gym_member($1,'Juan P','v1:k:n:c:t',$2,'1234') as r`,
    [gA, H("a")],
  )
).rows[0].r;
ok(
  dup.status === "duplicate" && dup.candidates.length === 1,
  "detecta duplicado por teléfono",
);
const m1id = m1.gym_member_id;

// Aislamiento entre gimnasios
ok(
  (
    await as(
      U.ownerB,
      "aal2",
      `select count(*)::int n from public.gym_members where gym_id=$1`,
      [gA],
    )
  ).rows[0].n === 0,
  "B no ve socios de A",
);
ok(
  (
    await err(() =>
      as(
        U.ownerB,
        "aal2",
        `select public.create_gym_member($1,'X','v1:k:n:c:t',$2,'1')`,
        [gA, H("b")],
      ),
    )
  )?.includes("FORBIDDEN"),
  "B no crea socios en A",
);
ok(
  (
    await err(() =>
      as(
        U.recA,
        "aal1",
        `select public.create_gym_member($1,'X','v1:k:n:c:t',$2,'12')`,
        [gA, H("c")],
      ),
    )
  )?.includes("MFA_REQUIRED"),
  "recepción sin MFA",
);
ok(
  (await as(U.recA, "aal1", `select count(*)::int n from public.gym_members`))
    .rows[0].n === 0,
  "sin MFA no ve socios",
);
ok(
  (
    await err(() =>
      as(
        U.recA,
        "aal2",
        `insert into public.payments(gym_id,gym_member_id,amount,currency,method,paid_at,registered_by,idempotency_key) values ($1,$2,1,'ARS','cash',now(),$3,gen_random_uuid())`,
        [gA, m1id, U.recA],
      ),
    )
  )?.includes("permission denied"),
  "insert directo prohibido",
);
ok(
  (
    await err(() =>
      as(U.athlete, "aal1", `select public.svc_claim_deliveries(10)`),
    )
  )?.includes("permission denied"),
  "svc_ prohibido a usuarios",
);
ok(
  (
    await err(() => as(U.athlete, "aal1", `select private.job_cleanup()`))
  )?.includes("permission denied"),
  "job_ prohibido a usuarios",
);

// Plan del gimnasio (insert directo como postgres: la RPC de planes la escribe DeepSeek)
const today = (await db.query(`select private.gym_today($1) d`, [gA])).rows[0]
  .d;
const plan = (
  await db.query(
    `insert into public.gym_plans(gym_id,name,period_unit,period_count) values ($1,'Mensual','month',1) returning id`,
    [gA],
  )
).rows[0].id;
await db.query(
  `insert into public.gym_plan_prices(gym_id,plan_id,amount,valid_from) values ($1,$2,30000,current_date - 60)`,
  [gA, plan],
);

// Fechas de fin de mes como funciones puras: cada período sale del ancla, no del período anterior.
const fechas = (
  await db.query(`select
    private.period_start('2027-01-31','month',1,1)::text feb, private.period_start('2027-01-31','month',1,2)::text mar,
    private.period_start('2027-11-30','month',3,1)::text bisiesto,
    private.membership_anchor('2027-03-20','fixed_day',10)::text antes,
    private.membership_anchor('2027-03-05','fixed_day',10)::text despues,
    private.membership_anchor('2027-01-05','fixed_day',10)::text enero`)
).rows[0];
ok(fechas.feb === '2027-02-28' && fechas.mar === '2027-03-31', 'alta el 31/01: 28/02 y después 31/03: ' + JSON.stringify(fechas));
ok(fechas.bisiesto === '2028-02-29', '30/11 + 3 meses es el 29/02/2028: ' + fechas.bisiesto);
ok(fechas.antes === '2027-03-10' && fechas.despues === '2027-02-10', 'día fijo antes y después del alta: ' + JSON.stringify(fechas));
ok(fechas.enero === '2026-12-10', 'día fijo en enero retrocede a diciembre: ' + fechas.enero);

const ms = (
  await as(
    U.recA,
    "aal2",
    `select public.create_membership($1,$2,$3,current_date) as id`,
    [gA, m1id, plan],
  )
).rows[0].id;
let inv = (
  await db.query(
    `select * from public.invoice_balances where membership_id=$1 order by period_start`,
    [ms],
  )
).rows;
ok(
  inv.length >= 1 && Number(inv[0].balance) === 30000,
  "cuota emitida al alta: " + JSON.stringify(inv.map((i) => i.balance)),
);
ok(
  (
    await err(() =>
      as(
        U.recA,
        "aal2",
        `select public.create_membership($1,$2,$3,current_date)`,
        [gA, m1id, plan],
      ),
    )
  )?.includes("ALREADY_EXISTS"),
  "membresía duplicada",
);
ok(
  (
    await db.query(`select private.member_access_status($1) s`, [
      m1id,
    ])
  ).rows[0].s === "yellow",
  "semáforo amarillo con cuota del día",
);

// Pagos: parcial + idempotencia + total + anulación + saldo a favor
const k1 = "11111111-1111-1111-1111-111111111111";
const p1 = (
  await as(
    U.recA,
    "aal2",
    `select public.register_payment($1,$2,10000,'cash',now(),$3) id`,
    [gA, m1id, k1],
  )
).rows[0].id;
const p1b = (
  await as(
    U.recA,
    "aal2",
    `select public.register_payment($1,$2,10000,'cash',now(),$3) id`,
    [gA, m1id, k1],
  )
).rows[0].id;
ok(p1 === p1b, "idempotencia: mismo id");
ok(
  (await db.query(`select count(*)::int n from public.payments`)).rows[0].n ===
    1,
  "idempotencia: un solo pago",
);
inv = (
  await db.query(
    `select * from public.invoice_balances where membership_id=$1`,
    [ms],
  )
).rows;
ok(
  inv[0].status === "partial" && Number(inv[0].balance) === 20000,
  "pago parcial",
);
const p2 = (
  await as(
    U.recA,
    "aal2",
    `select public.register_payment($1,$2,25000,'transfer',now(),gen_random_uuid()) id`,
    [gA, m1id],
  )
).rows[0].id;
inv = (
  await db.query(
    `select * from public.invoice_balances where membership_id=$1`,
    [ms],
  )
).rows;
ok(inv[0].status === "paid", "cuota pagada");
ok(
  Number(
    (
      await db.query(
        `select credit from public.member_credits where gym_member_id=$1`,
        [m1id],
      )
    ).rows[0].credit,
  ) === 5000,
  "saldo a favor 5000",
);
ok(
  (
    await db.query(`select private.member_access_status($1) s`, [
      m1id,
    ])
  ).rows[0].s === "green",
  "semáforo verde",
);
await as(
  U.recA,
  "aal2",
  `select public.void_payment($1,$2,'${ENC("cargado por error")}')`,
  [gA, p2],
);
inv = (
  await db.query(
    `select * from public.invoice_balances where membership_id=$1`,
    [ms],
  )
).rows;
ok(
  inv[0].status === "partial" && Number(inv[0].balance) === 20000,
  "anulación reabre la cuota",
);
ok(
  (
    await err(() =>
      as(U.recA, "aal2", `select public.void_payment($1,$2,'${ENC("otra vez")}')`, [
        gA,
        p2,
      ]),
    )
  )?.includes("ALREADY_VOIDED"),
  "no se anula dos veces",
);
ok(
  (
    await err(() =>
      db.query(`update public.payments set amount=1 where id=$1`, [p1]),
    )
  )?.includes("IMMUTABLE_ROW"),
  "pago inmutable",
);
ok(
  (
    await err(() =>
      db.query(`update public.invoices set amount=1 where membership_id=$1`, [
        ms,
      ]),
    )
  )?.includes("IMMUTABLE_ROW"),
  "cuota inmutable",
);
ok(
  (
    await err(() =>
      as(
        U.ownerB,
        "aal2",
        `select public.register_payment($1,$2,1,'cash',now(),gen_random_uuid())`,
        [gA, m1id],
      ),
    )
  )?.includes("FORBIDDEN"),
  "B no registra pagos en A",
);
ok(
  (
    await err(() =>
      as(
        U.recA,
        "aal2",
        `select public.register_payment($1,$2,10.555,'cash',now(),gen_random_uuid())`,
        [gA, m1id],
      ),
    )
  )?.includes("INVALID_INPUT"),
  "monto con 3 decimales",
);

// Límite del plan Free (10)
for (let i = 0; i < 9; i++) {
  const r = (
    await as(
      U.recA,
      "aal2",
      `select public.create_gym_member($1,$2,'v1:k:n:c:t',$3,'12') as r`,
      [gA, "S" + i, (i.toString(16) + "f").repeat(32)],
    )
  ).rows[0].r;
  await as(
    U.recA,
    "aal2",
    `select public.create_membership($1,$2,$3,current_date)`,
    [gA, r.gym_member_id, plan],
  );
}
const r11 = (
  await as(
    U.recA,
    "aal2",
    `select public.create_gym_member($1,'Once','v1:k:n:c:t',$2,'12') as r`,
    [gA, H("e")],
  )
).rows[0].r;
ok(
  (
    await err(() =>
      as(
        U.recA,
        "aal2",
        `select public.create_membership($1,$2,$3,current_date)`,
        [gA, r11.gym_member_id, plan],
      ),
    )
  )?.includes("PLAN_LIMIT_REACHED"),
  "límite Free 10",
);

// Invitación + vínculo + check-in
const tok = (
  await as(U.recA, "aal2", `select public.create_member_invite($1,$2) t`, [
    gA,
    m1id,
  ])
).rows[0].t;
await as(
  U.athlete,
  "aal1",
  `select public.set_my_phone('v1:k:n:c:t',$1,'5678')`,
  [H("d")],
);
const acc = (
  await as(U.athlete, "aal1", `select public.accept_member_invite($1) r`, [tok])
).rows[0].r;
ok(acc.gym_member_id === m1id, "invitación aceptada");
ok(
  (
    await err(() =>
      as(U.athlete, "aal1", `select public.accept_member_invite($1)`, [tok]),
    )
  )?.includes("TOKEN_INVALID"),
  "token de un solo uso",
);
ok(
  (await as(U.athlete, "aal1", `select count(*)::int n from public.invoices`))
    .rows[0].n === 1,
  "socio ve solo su cuota",
);
ok(
  (
    await as(
      U.athlete,
      "aal1",
      `select count(*)::int n from public.gym_members`,
    )
  ).rows[0].n === 1,
  "socio ve solo su ficha",
);
ok(
  (await as(U.athlete, "aal1", `select count(*)::int n from public.gyms`))
    .rows[0].n === 1,
  "socio ve solo su gimnasio",
);
const qr = (
  await as(U.recA, "aal2", `select public.issue_checkin_token($1) r`, [branchA])
).rows[0].r;
const ci = (
  await as(U.athlete, "aal1", `select public.checkin_by_qr($1) r`, [qr.token])
).rows[0].r;
ok(
  ci.status === "yellow" && ci.repeated === false,
  "check-in QR: " + JSON.stringify(ci),
);
const ci2 = (
  await as(U.athlete, "aal1", `select public.checkin_by_qr($1) r`, [qr.token])
).rows[0].r;
ok(ci2.repeated === true, "doble escaneo no duplica");
ok(
  (
    await err(() =>
      as(U.ownerB, "aal1", `select public.checkin_by_qr($1)`, [qr.token]),
    )
  )?.includes("NOT_A_MEMBER"),
  "no socio no hace check-in",
);
ok(
  (
    await err(() =>
      as(U.athlete, "aal1", `select public.checkin_by_qr($1)`, [
        "0".repeat(64),
      ]),
    )
  )?.includes("TOKEN_INVALID"),
  "token falso",
);
ok(
  (
    await err(() =>
      as(U.ownerB, "aal2", `select public.issue_checkin_token($1)`, [branchA]),
    )
  )?.includes("FORBIDDEN"),
  "B no emite QR de A",
);
ok(
  (
    await as(
      U.recA,
      "aal2",
      `select count(*)::int n from public.recent_checkins($1, now() - interval '1 hour')`,
      [branchA],
    )
  ).rows[0].n === 1,
  "tablet ve el check-in",
);

// Revelar teléfono: auditado
await as(U.recA, "aal2", `select public.reveal_member_contact($1,$2,'phone')`, [
  gA,
  m1id,
]);
ok(
  (
    await db.query(
      `select count(*)::int n from public.audit_logs where action='member.contact_revealed'`,
    )
  ).rows[0].n === 1,
  "revelar teléfono queda auditado",
);
ok(
  (
    await db.query(
      `select count(*)::int n from public.audit_logs where metadata ? 'amount'`,
    )
  ).rows[0].n === 0,
  "auditoría sin montos",
);

// Tareas
await db.query(
  `update public.gym_settings set late_fee_type='percent', late_fee_value=10, late_fee_after_days=0, invoice_lead_days=31`,
);
await db.query(`select private.job_emit_invoices()`);
await db.query(`select private.job_emit_invoices()`);
const nInv = (
  await db.query(
    `select count(*)::int n from public.invoices where membership_id=$1`,
    [ms],
  )
).rows[0].n;
ok(nInv === 1, "emisión idempotente con lead 31 días: " + nInv);
// Simular cuota vencida: membresía que arrancó hace 20 días
const m2 = (
  await as(
    U.recA,
    "aal2",
    `select public.create_gym_member($1,'Vencido','v1:k:n:c:t',$2,'99') as r`,
    [gB.length ? gA : gA, H("9")],
  )
).rows[0].r;
ok(m2.status === "created", "socio vencido creado");
await db.query(
  `update public.gym_saas_subscriptions set plan_code='max' where gym_id=$1`,
  [gA],
);
const ms2 = (
  await as(
    U.recA,
    "aal2",
    `select public.create_membership($1,$2,$3,current_date - 20) id`,
    [gA, m2.gym_member_id, plan],
  )
).rows[0].id;
// La gracia del recargo corre desde que se creó la cuota: se da por emitida hace un mes.
await db.query(`alter table public.invoices disable trigger invoices_guard`);
await db.query(`update public.invoices set created_at = now() - interval '30 days' where membership_id=$1`, [ms2]);
await db.query(`alter table public.invoices enable trigger invoices_guard`);
// Auditoría 4 B23: bloqueado no hay recargo, y al destrabarse la gracia (acá 0 días) corre desde la última noche bloqueada.
await db.transaction(async (tx) => {
  const fees = async () =>
    (await tx.query(`select count(*)::int n from public.invoice_adjustments where kind='late_fee' and invoice_id in (select id from public.invoices where membership_id=$1)`, [ms2])).rows[0].n;
  await tx.query(`update public.gyms set status='suspended' where id=$1`, [gA]);
  await tx.query(`select private.job_apply_late_fees()`);
  const from = (await tx.query(`select (late_fees_from = current_date) hoy from public.gym_settings where gym_id=$1`, [gA])).rows[0].hoy;
  await tx.query(`update public.gyms set status='active' where id=$1`, [gA]);
  await tx.query(`select private.job_apply_late_fees()`);
  ok(from === true && (await fees()) === 0, "recién destrabado no caen los recargos de golpe");
  await tx.query(`update public.gym_settings set late_fees_from = current_date - 1 where gym_id=$1`, [gA]);
  await tx.query(`select private.job_apply_late_fees()`);
  ok((await fees()) === 1, "la noche siguiente a destrabarse el recargo sale");
  await tx.rollback();
});
await db.query(`select private.job_apply_late_fees()`);
await db.query(`select private.job_apply_late_fees()`);
const lf = (
  await db.query(
    `select count(*)::int n, sum(amount) s from public.invoice_adjustments where kind='late_fee' and invoice_id in (select id from public.invoices where membership_id=$1)`,
    [ms2],
  )
).rows[0];
ok(
  lf.n === 1 && Number(lf.s) === 3000,
  "recargo 10% una sola vez: " + JSON.stringify(lf),
);
ok(
  (
    await db.query(`select private.member_access_status($1) s`, [
      m2.gym_member_id,
    ])
  ).rows[0].s === "red",
  "semáforo rojo (vencida > gracia)",
);
// Borde de la gracia: la cuota venció hace 20 días. Con 20 de gracia hoy es el último día; con 19 terminó ayer.
await db.transaction(async (tx) => {
  const semaforo = async (grace) => {
    await tx.query(`update public.gym_settings set grace_days=$2 where gym_id=$1`, [gA, grace]);
    return (await tx.query(`select private.member_access_status($1) s`, [m2.gym_member_id])).rows[0].s;
  };
  ok((await semaforo(20)) === 'yellow', 'el último día de gracia el semáforo sigue amarillo');
  ok((await semaforo(19)) === 'red', 'al día siguiente de la gracia el semáforo queda rojo');
  await tx.rollback();
});
await db.query(`select private.job_due_reminders()`);
await db.query(`select private.job_usage_snapshots()`);
// A es Max: con el informe al dueño prendido no recibe el resumen viejo (P3). Se apaga para que lo reciba.
await db.query(`insert into public.owner_report_settings (gym_id, frequency) values ($1,'off')`, [gA]);
await db.query(`select private.job_weekly_owner_summary()`);
// Auditoría 4: si la tarea no corrió el lunes, el informe al dueño sale en la corrida siguiente, una sola vez (2027-05-19 es miércoles).
await db.transaction(async (tx) => {
  await tx.query(`update public.owner_report_settings set frequency='weekly' where gym_id=$1`, [gA]);
  const first = (await tx.query(`select private.owner_report_for($1,'2027-05-19') n`, [gA])).rows[0].n;
  const run = (await tx.query(`select period_start::text s, period_end::text e from public.owner_report_runs where gym_id=$1`, [gA])).rows[0];
  const again = (await tx.query(`select private.owner_report_for($1,'2027-05-20') n`, [gA])).rows[0].n;
  ok(first >= 1 && run?.s === "2027-05-10" && run?.e === "2027-05-16" && again === 0, "informe al dueño fuera del lunes: " + JSON.stringify({ first, run, again }));
  // Ronda 2: más de 3 días después del cierre no se recupera (Max prendido un jueves, o pasar a mensual el 28).
  const thursday = (await tx.query(`select private.owner_report_for($1,'2027-05-27') n`, [gA])).rows[0].n;
  await tx.query(`update public.owner_report_settings set frequency='monthly' where gym_id=$1`, [gA]);
  const monthly28 = (await tx.query(`select private.owner_report_for($1,'2027-05-28') n`, [gA])).rows[0].n;
  ok(thursday === 0 && monthly28 === 0, "informe al dueño no recupera un período viejo: " + JSON.stringify({ thursday, monthly28 }));
  await tx.rollback();
});
await db.query(`select private.job_owner_reports()`);
await db.query(`select private.job_cash_alerts()`);
await db.query(`select private.job_auto_notices()`);
await db.query(`select private.job_end_memberships()`);
await db.query(`select private.job_cleanup()`);
ok(
  (
    await db.query(
      `select count(*)::int n from public.job_runs where ok is not true`,
    )
  ).rows[0].n === 0,
  "tareas sin errores",
);
ok(
  (
    await db.query(
      `select count(*)::int n from public.notification_deliveries where template='owner_weekly_summary.v1'`,
    )
  ).rows[0].n === 2,
  "resumen semanal a 2 dueños",
);
// Baja programada: la tarea la cierra cuando llega la fecha, no antes (se deshace al final).
await db.transaction(async (tx) => {
  const estado = async () => (await tx.query(`select status, ended_at from public.memberships where id=$1`, [ms2])).rows[0];
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U.recA, aal: 'aal2', role: 'authenticated' })]);
  await tx.query(`set local role authenticated`);
  await tx.query(`select public.cancel_membership($1,$2,current_date + 5,'${ENC("Se muda de barrio")}')`, [gA, ms2]);
  await tx.query(`reset role`);
  await tx.query(`select private.job_end_memberships()`);
  ok((await estado()).status === 'active', 'la baja programada no se cierra antes de su fecha');
  // El reloj no se puede adelantar: se corre la fecha de baja a hoy, que es lo que ve la tarea esa noche.
  await tx.query(`update public.memberships set cancel_effective_date = current_date where id=$1`, [ms2]);
  await tx.query(`select private.job_end_memberships()`);
  const fin = await estado();
  ok(fin.status === 'ended' && fin.ended_at !== null, 'la baja programada se cierra cuando llega la fecha: ' + fin.status);
  await tx.rollback();
});

// Worker de avisos como service_role
const claimed = await db.transaction(async (tx) => {
  await tx.query("set local role service_role");
  return tx.query(`select * from public.svc_claim_deliveries(100)`);
});
ok(claimed.rows.length >= 2, "worker toma avisos: " + claimed.rows.length);
// Un aviso que ya se está enviando no se toma dos veces: otra pasada no devuelve ninguno de los tomados.
const reclaimed = await db.transaction(async (tx) => {
  await tx.query("set local role service_role");
  return tx.query(`select id from public.svc_claim_deliveries(100)`);
});
ok(
  !reclaimed.rows.some((r) => claimed.rows.some((c) => c.id === r.id)),
  "un aviso en curso no se toma dos veces: " + reclaimed.rows.length,
);
await db.transaction(async (tx) => {
  await tx.query("set local role service_role");
  await tx.query(
    `select public.svc_complete_delivery($1,'failed',null,'boom')`,
    [claimed.rows[0].id],
  );
});
ok(
  (
    await db.query(
      `select status from public.notification_deliveries where id=$1`,
      [claimed.rows[0].id],
    )
  ).rows[0].status === "pending",
  "falla → reintento",
);

// Auditoría 4 · B10: 'deferred' (Resend rechazó por la cuenta) vuelve a pendiente sin gastar el intento ni correr la fecha.
const deferredId = claimed.rows[1].id;
const deferredRow = async () =>
  (await db.query(`select status, attempts, not_before, locked_until, last_error from public.notification_deliveries where id=$1`, [deferredId])).rows[0];
const deferredBefore = await deferredRow();
await db.transaction(async (tx) => {
  await tx.query("set local role service_role");
  await tx.query(`select public.svc_complete_delivery($1,'deferred',null,'resend: daily_quota_exceeded')`, [deferredId]);
});
const deferredAfter = await deferredRow();
ok(
  deferredAfter.status === "pending" && deferredAfter.attempts === deferredBefore.attempts - 1 &&
    deferredAfter.not_before.getTime() === deferredBefore.not_before.getTime() && deferredAfter.locked_until > new Date() &&
    deferredAfter.last_error === "resend: daily_quota_exceeded",
  "deferred → pendiente y trabado, sin gastar el intento: " + JSON.stringify(deferredAfter),
);
// Trabado un minuto: el lote siguiente de la misma corrida no lo vuelve a traer (así el worker no corta la corrida).
const afterDefer = await db.transaction(async (tx) => {
  await tx.query("set local role service_role");
  return tx.query(`select id from public.svc_claim_deliveries(200)`);
});
ok(!afterDefer.rows.some((r) => r.id === deferredId), "el email postergado no vuelve en el lote siguiente");
// Un postergado que tenía que salir hace más de 24 horas vence: no sale días después con datos viejos.
const staleId = (await db.query(`insert into public.notification_deliveries (user_id,channel,template,dedupe_key,not_before)
  values ($1,'email','stale_test.v1','b10-stale', now() - interval '25 hours') returning id`, [U.athlete])).rows[0].id;
await db.transaction(async (tx) => {
  await tx.query("set local role service_role");
  await tx.query(`select public.svc_complete_delivery($1,'deferred',null,'resend: monthly_quota_exceeded')`, [staleId]);
});
const stale = (await db.query(`select status, locked_until from public.notification_deliveries where id=$1`, [staleId])).rows[0];
ok(stale.status === "failed" && stale.locked_until === null, "un postergado de más de 24 h queda fallido: " + JSON.stringify(stale));
ok(
  (await err(() => db.transaction(async (tx) => {
    await tx.query("set local role service_role");
    await tx.query(`select public.svc_complete_delivery($1,'cualquiera')`, [deferredId]);
  })))?.includes("INVALID_INPUT"),
  "un estado desconocido se sigue rechazando",
);
// Con emails viejos trabados, el lote igual trae el push más nuevo (se toma parejo de cada canal).
await db.query(`insert into public.notification_deliveries (user_id,channel,template,dedupe_key,not_before)
  select $1,'email','fair_test.v1','b10-email-'||n, now() - make_interval(days => 30 - n) from generate_series(1,5) n`, [U.athlete]);
await db.query(`insert into public.notification_deliveries (user_id,channel,template,dedupe_key,not_before)
  values ($1,'push','fair_test.v1','b10-push', now() - interval '1 day')`, [U.athlete]);
const claimKeys = async (limit) =>
  (await db.transaction(async (tx) => {
    await tx.query("set local role service_role");
    return tx.query(`select dedupe_key from public.svc_claim_deliveries($1)`, [limit]);
  })).rows.map((r) => r.dedupe_key).sort();
const fairBatch = await claimKeys(2);
ok(fairBatch.join() === "b10-email-1,b10-push", "el lote reparte entre email y push: " + fairBatch);
ok((await claimKeys(1)).join() === "b10-email-2", "lo ya tomado no se vuelve a tomar");
await db.query(`update public.notification_deliveries set status='skipped' where template='fair_test.v1'`);

// Admin
ok(
  (
    await err(() =>
      as(U.admin, "aal2", `select * from public.admin_list_gyms()`),
    )
  )?.includes("FORBIDDEN"),
  "admin sin rol",
);
await db.query(
  `insert into public.platform_staff(user_id, role) values ($1,'superadmin')`,
  [U.admin],
);
ok(
  (
    await err(() =>
      as(U.admin, "aal1", `select * from public.admin_list_gyms()`),
    )
  )?.includes("MFA_REQUIRED"),
  "admin sin MFA",
);
ok(
  (
    await as(
      U.admin,
      "aal2",
      `select count(*)::int n from public.admin_list_gyms()`,
    )
  ).rows[0].n === 2,
  "admin lista gimnasios",
);
ok(
  (await as(U.admin, "aal2", `select count(*)::int n from public.payments`))
    .rows[0].n === 0,
  "admin NO ve pagos de socios",
);
await as(
  U.admin,
  "aal2",
  `select public.admin_set_gym_status($1,'suspended','${ENC("Falta de pago SaaS")}')`,
  [gB],
);
ok(
  (
    await err(() =>
      as(
        U.ownerB,
        "aal2",
        `select public.create_gym_member($1,'X','v1:k:n:c:t',$2,'12')`,
        [gB, H("1")],
      ),
    )
  )?.includes("GYM_NOT_WRITABLE"),
  "suspendido = solo lectura",
);

// Guardia: ninguna función admin_* toca tablas del circuito socio→gimnasio
const bad = (
  await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname like 'admin\\_%'
  and p.prosrc ~* '(public\\.(payments|payment_voids|payment_allocations|invoices|invoice_adjustments|invoice_balances|member_credits|gym_plan_prices))\\M'`)
).rows;
ok(
  bad.length === 0,
  "admin_* sin tablas de cobros a socios: " + JSON.stringify(bad),
);

// Toda tabla de public con RLS activa
const noRls = (
  await db.query(
    `select relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and not c.relrowsecurity`,
  )
).rows;
ok(noRls.length === 0, "RLS en todas las tablas: " + JSON.stringify(noRls));
// Ninguna vista de public sin security_invoker: correría como su dueño y saltearía el RLS de sus tablas (auditoría 4, B21).
const noInvoker = (
  await db.query(
    `select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='v' and not exists (select 1 from unnest(coalesce(c.reloptions,'{}')) o where o ~* '^security_invoker=(true|on|1|yes)$')`,
  )
).rows;
ok(noInvoker.length === 0, "security_invoker en todas las vistas: " + JSON.stringify(noInvoker));
// Ninguna función security definer sin search_path fijo
const noPath = (
  await db.query(
    `select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%')`,
  )
).rows;
ok(
  noPath.length === 0,
  "security definer con search_path: " + JSON.stringify(noPath),
);

// T14 · Configuración del gimnasio (update_gym, update_gym_settings, create_branch, update_branch)
ok((await err(() => as(U.recA, 'aal2', `select public.update_gym($1,'X','Y')`, [gA])))?.includes('FORBIDDEN'), 'recepción no edita el gimnasio');
ok((await as(U.ownerA, 'aal2', `select public.update_gym($1,' Gym A Renombrado ','Alias: GYMA.PAGOS')`, [gA])).rows.length === 1, 'dueño edita el gimnasio');
const gymRow = (await db.query(`select name, payment_instructions from public.gyms where id=$1`, [gA])).rows[0];
ok(gymRow.name === 'Gym A Renombrado' && gymRow.payment_instructions === 'Alias: GYMA.PAGOS', 'guardó nombre e instrucciones');
ok((await err(() => as(U.ownerA, 'aal2', `select public.update_gym($1,'X',null)`, [gA])))?.includes('INVALID_INPUT'), 'nombre demasiado corto');
ok((await err(() => as(U.ownerB, 'aal2', `select public.update_gym($1,'Robado',null)`, [gA])))?.includes('FORBIDDEN'), 'B no edita el gimnasio A');

ok((await err(() => as(U.ownerA, 'aal2', `select public.update_gym_settings($1,99,3,7,'none',0,10,10)`, [gA])))?.includes('INVALID_INPUT'), 'grace_days fuera de rango');
ok((await as(U.ownerA, 'aal2', `select public.update_gym_settings($1,7,5,14,'percent',10,0,21)`, [gA])).rows.length === 1, 'dueño edita los ajustes');
const st = (await db.query(`select grace_days, late_fee_type, late_fee_value, invoice_lead_days from public.gym_settings where gym_id=$1`, [gA])).rows[0];
ok(st.grace_days === 7 && st.late_fee_type === 'percent' && Number(st.late_fee_value) === 10 && st.invoice_lead_days === 14, 'guardó los ajustes');

// Sedes solo en Max (20261121000003): el gimnasio A ya está en Max desde los escenarios de cuotas.
ok((await db.query(`select plan_code from public.gym_saas_subscriptions where gym_id=$1`, [gA])).rows[0].plan_code === 'max', 'A está en Max para crear sedes');
await db.query(`update public.gym_saas_subscriptions set plan_code='plus' where gym_id=$1`, [gA]);
ok((await err(() => as(U.ownerA, 'aal2', `select public.create_branch($1,'Sucursal 2',null)`, [gA])))?.includes('BRANCHES_NOT_IN_PLAN'), 'segunda sede exige el plan Max');
await db.query(`update public.gym_saas_subscriptions set plan_code='max' where gym_id=$1`, [gA]);
await db.query(`update public.saas_plans set max_branches=1 where code = (select plan_code from public.gym_saas_subscriptions where gym_id=$1)`, [gA]);
ok((await err(() => as(U.ownerA, 'aal2', `select public.create_branch($1,'Sucursal 2',null)`, [gA])))?.includes('BRANCH_LIMIT_REACHED'), 'límite de sucursales del plan');
await db.query(`update public.saas_plans set max_branches=null where code = (select plan_code from public.gym_saas_subscriptions where gym_id=$1)`, [gA]);
const b2 = (await as(U.ownerA, 'aal2', `select public.create_branch($1,'Sucursal 2','Av. Siempre Viva 742') as id`, [gA])).rows[0].id;
ok(!!b2, 'dueño crea la segunda sucursal');
ok((await err(() => as(U.ownerB, 'aal2', `select public.update_branch($1,'Robada',null,false)`, [b2])))?.includes('FORBIDDEN'), 'B no toca la sucursal de A');
await as(U.ownerA, 'aal2', `select public.update_branch($1,'Sucursal 2 bis',null,true)`, [b2]);
ok((await db.query(`select name from public.gym_branches where id=$1`, [b2])).rows[0].name === 'Sucursal 2 bis', 'dueño renombra la sucursal');
await as(U.ownerA, 'aal2', `select public.update_branch($1,'Central',null,false)`, [branchA]);
ok((await err(() => as(U.ownerA, 'aal2', `select public.update_branch($1,'Sucursal 2 bis',null,false)`, [b2])))?.includes('INVALID_INPUT'), 'no se puede quedar sin sucursal activa');
await as(U.ownerA, 'aal2', `select public.update_branch($1,'Central',null,true)`, [branchA]);

// T15 · Equipo: invitar, aceptar, revocar y cambiar roles
const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const invited = '00000000-0000-0000-0000-0000000000c7';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'nuevo@x.com',now())`, [invited]);
await as(invited, 'aal1', `select public.upsert_my_profile('Nuevo',true,'t1','p1')`);

ok((await err(() => as(U.recA, 'aal2', `select public.invite_staff($1,$2,'n•••@x.com','trainer')`, [gA, sha256('nuevo@x.com')])))?.includes('FORBIDDEN'), 'recepción no invita');
const inviteToken = (await as(U.ownerA, 'aal2', `select public.invite_staff($1,$2,'n•••@x.com','trainer') as t`, [gA, sha256('nuevo@x.com')])).rows[0].t;
ok(typeof inviteToken === 'string' && inviteToken.length === 64, 'dueño invita y recibe el token');
ok((await err(() => as(U.ownerA, 'aal2', `select public.invite_staff($1,$2,'x','owner')`, [gA, sha256('nuevo@x.com')])))?.match(/ALREADY_EXISTS|INVALID_INPUT/) !== null, 'no se invita dos veces al mismo email');
ok((await err(() => as(U.athlete, 'aal1', `select public.accept_staff_invite($1)`, [inviteToken])))?.includes('EMAIL_MISMATCH'), 'otro email no puede aceptar');
const accepted = (await as(invited, 'aal1', `select public.accept_staff_invite($1) r`, [inviteToken])).rows[0].r;
ok(accepted.slug === 'gym-a' && !!accepted.gym_id, 'el invitado acepta y recibe el gimnasio');
ok((await err(() => as(invited, 'aal1', `select public.accept_staff_invite($1)`, [inviteToken])))?.includes('TOKEN_INVALID'), 'el token sirve una sola vez');
ok((await as(invited, 'aal2', `select count(*)::int n from public.gym_members where gym_id=$1`, [gA])).rows[0].n >= 1, 'el nuevo staff ve los socios');

const invite2 = (await as(U.ownerA, 'aal2', `select public.invite_staff($1,$2,'o•••@x.com','reception') as t`, [gA, sha256('otro@x.com')])).rows[0].t;
await as(U.ownerA, 'aal2', `select public.revoke_staff_invite($1,(select id from public.gym_staff_invites where token_sha256=$2))`, [gA, sha256(invite2)]);
ok((await err(() => as(invited, 'aal1', `select public.accept_staff_invite($1)`, [invite2])))?.includes('TOKEN_INVALID'), 'la invitación revocada no sirve');

const staffRow = (await db.query(`select id from public.gym_staff where gym_id=$1 and user_id=$2`, [gA, invited])).rows[0].id;
ok((await err(() => as(U.recA, 'aal2', `select public.change_staff_role($1,$2,'trainer')`, [gA, staffRow])))?.includes('FORBIDDEN'), 'recepción no cambia roles');
await as(U.ownerA, 'aal2', `select public.change_staff_role($1,$2,'reception')`, [gA, staffRow]);
ok((await db.query(`select role from public.gym_staff where id=$1`, [staffRow])).rows[0].role === 'reception', 'dueño cambia el rol');
const ownerRow = (await db.query(`select id from public.gym_staff where gym_id=$1 and user_id=$2`, [gA, U.ownerA])).rows[0].id;
ok((await err(() => as(U.ownerA, 'aal2', `select public.revoke_staff($1,$2)`, [gA, ownerRow])))?.includes('LAST_OWNER'), 'no se puede quedar sin dueño');
ok((await err(() => as(U.ownerA, 'aal2', `select public.change_staff_role($1,$2,'trainer')`, [gA, ownerRow])))?.includes('LAST_OWNER'), 'el último dueño no se degrada');
await as(U.ownerA, 'aal2', `select public.revoke_staff($1,$2)`, [gA, staffRow]);
ok((await db.query(`select status from public.gym_staff where id=$1`, [staffRow])).rows[0].status === 'revoked', 'dueño revoca el acceso');

// T16 · Socios: búsqueda, ficha, contacto, archivo
await db.query(`update public.gym_staff set role='trainer', status='active', revoked_at=null where gym_id=$1 and user_id=$2`, [gA, invited]);
const found = (await as(U.recA, 'aal2', `select public.search_gym_members($1,'Juan',null) r`, [gA])).rows[0].r;
ok(found.length === 1 && found[0].display_name === 'Juan Pérez', 'busca por nombre');
ok(found[0].balance_due !== null && found[0].phone_hint === '1234', 'la recepción ve deuda y el hint del teléfono');
const byPhone = (await as(U.recA, 'aal2', `select public.search_gym_members($1,null,$2) r`, [gA, H('a')])).rows[0].r;
ok(byPhone.length === 1 && byPhone[0].gym_member_id === m1id, 'busca por índice ciego del teléfono');
ok((await as(U.ownerB, 'aal2', `select public.search_gym_members($1,null,$2) r`, [gB, H('a')])).rows[0].r.length === 0, 'el índice ciego no cruza gimnasios');
ok((await err(() => as(U.ownerB, 'aal2', `select public.search_gym_members($1,'Juan',null)`, [gA])))?.includes('FORBIDDEN'), 'B no busca en A');
const forTrainer = (await as(invited, 'aal2', `select public.search_gym_members($1,'Juan',null) r`, [gA])).rows[0].r;
ok(forTrainer.length === 1 && forTrainer[0].balance_due === null, 'el entrenador ve la lista sin plata');
ok(forTrainer[0].phone_hint === null && forTrainer[0].email_hint === null, 'el entrenador no recibe pistas de contacto en la lista');
ok((await err(() => as(invited, 'aal2', `select public.search_gym_members($1,null,$2)`, [gA, H('a')])))?.includes('FORBIDDEN'), 'el entrenador no busca por teléfono');
ok((await err(() => as(invited, 'aal2', `select phone_encrypted, phone_hmac from public.gym_members where gym_id=$1`, [gA])))?.includes('permission denied'), 'el entrenador no lee el teléfono cifrado ni su índice por select directo');
ok((await err(() => as(invited, 'aal2', `select public.register_payment($1,$2,1000,'cash',now(),gen_random_uuid())`, [gA, m1id])))?.includes('FORBIDDEN'), 'el entrenador no registra cobros');
ok((await err(() => as(invited, 'aal2', `select public.void_payment($1,$2,'no corresponde')`, [gA, p1])))?.includes('FORBIDDEN'), 'el entrenador no anula pagos');

const memberOwner = (await as(U.ownerA, 'aal2', `select public.get_gym_member($1,$2) r`, [gA, m1id])).rows[0].r;
ok(memberOwner.payments.length >= 1 && memberOwner.invoices.length >= 1, 'la ficha trae cuotas y pagos');
ok('medical_expires_on' in memberOwner, 'el dueño ve el vencimiento del apto');
const memberTrainer = (await as(invited, 'aal2', `select public.get_gym_member($1,$2) r`, [gA, m1id])).rows[0].r;
ok(!('invoices' in memberTrainer) && !('payments' in memberTrainer), 'el entrenador no ve cuotas ni pagos');
ok(memberTrainer.checkins.length === 1, 'el entrenador sí ve los check-ins');
ok(!('phone_hint' in memberTrainer) && !('email_hint' in memberTrainer), 'el entrenador no recibe pistas de contacto (P3-08)');
ok((await db.query(`select count(*)::int n from public.audit_logs where actor_id=$1 and action='member.view' and target_id=$2`, [invited, m1id])).rows[0].n >= 1, 'la ficha que abre el entrenador queda auditada');
ok(typeof memberOwner.balance_due === 'string' && !('balance_due' in memberTrainer), 'la deuda de la ficha viaja como texto y el entrenador no la ve');

await as(U.recA, 'aal2', `select public.update_gym_member_name($1,$2,'Juan Pérez Gómez')`, [gA, m1id]);
ok((await db.query(`select display_name from public.gym_members where id=$1`, [m1id])).rows[0].display_name === 'Juan Pérez Gómez', 'renombra la ficha');
ok((await err(() => as(U.ownerB, 'aal2', `select public.update_gym_member_name($1,$2,'Robado')`, [gA, m1id])))?.includes('FORBIDDEN'), 'B no renombra fichas de A');
ok((await err(() => as(U.recA, 'aal2', `select public.update_gym_member_name($1,$2,'')`, [gA, m1id])))?.includes('INVALID_INPUT'), 'nombre vacío');

const dupPhone = (await as(U.recA, 'aal2', `select public.set_gym_member_phone($1,$2,'v1:k:n:c:t',$3,'1234') r`, [gA, r11.gym_member_id, H('a')])).rows[0].r;
ok(dupPhone.status === 'duplicate' && dupPhone.candidates.length === 1, 'avisa el teléfono duplicado');
const forced = (await as(U.recA, 'aal2', `select public.set_gym_member_phone($1,$2,'v1:k:n:c:t',$3,'1234',true) r`, [gA, r11.gym_member_id, H('a')])).rows[0].r;
ok(forced.status === 'updated', 'se puede forzar el duplicado');
await as(U.recA, 'aal2', `select public.set_gym_member_phone($1,$2,null,null,null)`, [gA, r11.gym_member_id]);
ok((await db.query(`select phone_hint from public.gym_members where id=$1`, [r11.gym_member_id])).rows[0].phone_hint === null, 'null en los tres borra el teléfono');
ok((await err(() => as(U.recA, 'aal2', `select public.set_gym_member_phone($1,$2,'v1:k:n:c:t',null,'1234')`, [gA, r11.gym_member_id])))?.includes('INVALID_INPUT'), 'cifrado sin hmac se rechaza');

ok((await err(() => as(U.recA, 'aal2', `select public.archive_gym_member($1,$2,'${ENC("no viene más")}')`, [gA, m1id])))?.includes('HAS_ACTIVE_MEMBERSHIP'), 'no se archiva con membresía activa');
// Auditoría 4 (menor · 20261209050008): un motivo más largo que el tope de la auditoría da INVALID_INPUT, no un error crudo.
ok((await err(() => as(U.recA, 'aal2', `select public.archive_gym_member($1,$2,$3)`, [gA, r11.gym_member_id, 'x'.repeat(501)])))?.includes('INVALID_INPUT'),
  'archivar con un motivo de más de 500 caracteres da INVALID_INPUT');
await as(U.recA, 'aal2', `select public.archive_gym_member($1,$2,'${ENC("duplicado")}')`, [gA, r11.gym_member_id]);
ok((await db.query(`select status from public.gym_members where id=$1`, [r11.gym_member_id])).rows[0].status === 'archived', 'archiva la ficha');
await as(U.recA, 'aal2', `select public.unarchive_gym_member($1,$2)`, [gA, r11.gym_member_id]);
ok((await db.query(`select status from public.gym_members where id=$1`, [r11.gym_member_id])).rows[0].status === 'active', 'desarchiva la ficha');

// T17 · Link del gimnasio (QR) y solicitudes de ingreso
const joiner = '00000000-0000-0000-0000-0000000000d1';
const joiner2 = '00000000-0000-0000-0000-0000000000d2';
for (const [id, email] of [[joiner, 'joiner@x.com'], [joiner2, 'joiner2@x.com']]) {
  await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())`, [id, email]);
  await as(id, 'aal1', `select public.upsert_my_profile('${email.split('@')[0]}',true,'t1','p1')`);
}

const linkToken = (await as(U.recA, 'aal2', `select public.create_join_link($1) t`, [gA])).rows[0].t;
ok(typeof linkToken === 'string' && linkToken.length === 64, 'recepción genera el link del gimnasio');
ok((await err(() => as(invited, 'aal2', `select public.create_join_link($1)`, [gA])))?.includes('FORBIDDEN'), 'el entrenador no genera el link');
ok((await as(joiner, 'aal1', `select public.preview_join_link($1) r`, [linkToken])).rows[0].r.gym_name === 'Gym A Renombrado', 'la vista previa muestra el gimnasio');
ok((await err(() => as(joiner, 'aal1', `select public.preview_join_link('0')`)))?.includes('TOKEN_INVALID'), 'token inválido');
const second = (await as(U.recA, 'aal2', `select public.create_join_link($1) t`, [gA])).rows[0].t;
ok((await err(() => as(joiner, 'aal1', `select public.preview_join_link($1)`, [linkToken])))?.includes('TOKEN_INVALID'), 'el link viejo se revoca');

ok((await as(joiner, 'aal1', `select public.request_join($1,true) r`, [second])).rows[0].r.status === 'pending', 'pide ingreso con el teléfono');
ok((await as(joiner, 'aal1', `select public.request_join($1,true) r`, [second])).rows[0].r.status === 'pending', 'pedir dos veces no duplica');
const pendingReq = (await db.query(`select count(*)::int n from public.gym_join_requests where gym_id=$1 and user_id=$2`, [gA, joiner])).rows[0].n;
ok(pendingReq === 1, 'una sola solicitud pendiente');
ok((await as(U.ownerA, 'aal2', `select count(*)::int n from public.notifications where template='gym_join_request.v1'`)).rows[0].n >= 1, 'avisa al equipo en la app');
ok((await err(() => as(invited, 'aal2', `select public.resolve_join_request($1,(select id from public.gym_join_requests where user_id=$2),'approve')`, [gA, joiner])))?.includes('FORBIDDEN'), 'el entrenador no resuelve solicitudes');

const req1 = (await db.query(`select id from public.gym_join_requests where gym_id=$1 and user_id=$2`, [gA, joiner])).rows[0].id;
const approved = (await as(U.recA, 'aal2', `select public.resolve_join_request($1,$2,'approve') r`, [gA, req1])).rows[0].r;
ok(approved.status === 'approved' && !!approved.gym_member_id, 'la recepción aprueba y crea la ficha');
ok((await db.query(`select source, user_id from public.gym_members where id=$1`, [approved.gym_member_id])).rows[0].source === 'join_request', 'la ficha queda con source join_request');
ok((await err(() => as(joiner, 'aal1', `select public.request_join($1,false)`, [second])))?.includes('ALREADY_LINKED'), 'ya vinculado no puede volver a pedir');
// Auditoría 3 #6: dado de baja (ficha archivada), vuelve a pedir; aprobarlo reactiva su ficha en vez de crear otra.
await as(U.recA, 'aal2', `select public.archive_gym_member($1,$2,'${ENC("se fue")}')`, [gA, approved.gym_member_id]);
ok((await as(joiner, 'aal1', `select public.request_join($1,false) r`, [second])).rows[0].r.status === 'pending', 'con la ficha archivada puede volver a pedir');
const backReq = (await db.query(`select id from public.gym_join_requests where gym_id=$1 and user_id=$2 and status='pending'`, [gA, joiner])).rows[0].id;
ok((await as(U.recA, 'aal2', `select public.resolve_join_request($1,$2,'approve') r`, [gA, backReq])).rows[0].r.gym_member_id === approved.gym_member_id, 'aprobarlo devuelve su ficha de antes');
ok((await db.query(`select status from public.gym_members where id=$1`, [approved.gym_member_id])).rows[0].status === 'active', 'y la reactiva');

await as(joiner2, 'aal1', `select public.request_join($1,false)`, [second]);
const req2 = (await db.query(`select id from public.gym_join_requests where gym_id=$1 and user_id=$2`, [gA, joiner2])).rows[0].id;
const linked = (await as(U.recA, 'aal2', `select public.resolve_join_request($1,$2,'approve',$3) r`, [gA, req2, r11.gym_member_id])).rows[0].r;
ok(linked.gym_member_id === r11.gym_member_id, 'aprobar puede vincular una ficha existente');
ok((await db.query(`select user_id from public.gym_members where id=$1`, [r11.gym_member_id])).rows[0].user_id === joiner2, 'la ficha existente queda vinculada');

const joiner3 = '00000000-0000-0000-0000-0000000000d3';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'joiner3@x.com',now())`, [joiner3]);
await as(joiner3, 'aal1', `select public.upsert_my_profile('joiner3',true,'t1','p1')`);
await as(joiner3, 'aal1', `select public.request_join($1,false)`, [second]);
const req3 = (await db.query(`select id from public.gym_join_requests where gym_id=$1 and user_id=$2`, [gA, joiner3])).rows[0].id;
await as(U.recA, 'aal2', `select public.resolve_join_request($1,$2,'reject')`, [gA, req3]);
ok((await db.query(`select status from public.gym_join_requests where id=$1`, [req3])).rows[0].status === 'rejected', 'la recepción rechaza la solicitud');
ok((await err(() => as(U.ownerB, 'aal2', `select public.resolve_join_request($1,$2,'approve')`, [gA, req3])))?.includes('FORBIDDEN'), 'B no resuelve solicitudes de A');
// Auditoría 3 #2: el dueño desvincula la cuenta de una ficha, también archivada; recepción no puede.
await as(joiner3, 'aal1', `select public.request_join($1,false)`, [second]);
const req3b = (await db.query(`select id from public.gym_join_requests where gym_id=$1 and user_id=$2 and status='pending'`, [gA, joiner3])).rows[0].id;
const taken = (await as(U.recA, 'aal2', `select public.resolve_join_request($1,$2,'approve') r`, [gA, req3b])).rows[0].r.gym_member_id;
await as(U.recA, 'aal2', `select public.archive_gym_member($1,$2,'${ENC("reclamo")}')`, [gA, taken]);
const seesTaken = async () => (await as(joiner3, 'aal1', `select count(*)::int n from public.gym_members where id=$1`, [taken])).rows[0].n;
ok((await seesTaken()) === 1, 'archivada, la cuenta vinculada la sigue viendo');
ok((await err(() => as(U.recA, 'aal2', `select public.unlink_gym_member($1,$2,null)`, [gA, taken])))?.includes('FORBIDDEN'), 'recepción no desvincula');
ok((await err(() => as(U.ownerB, 'aal2', `select public.unlink_gym_member($1,$2,null)`, [gA, taken])))?.includes('FORBIDDEN'), 'el dueño de otro gimnasio no desvincula');
await as(U.ownerA, 'aal2', `select public.unlink_gym_member($1,$2,'${ENC("no es su cuenta")}')`, [gA, taken]);
ok((await seesTaken()) === 0, 'desvinculada, la cuenta ya no la ve');
// Revisión 28/11 (20261209140001): se borra el teléfono que copió la cuenta (aunque después lo cambie); el de recepción queda.
const ulUser = '00000000-0000-0000-0000-000000005002';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'g5-ul@x.com',now())`, [ulUser]);
await as(ulUser, 'aal1', `select public.upsert_my_profile('g5-ul',true,'t1','p1')`);
await db.query(`insert into public.user_contacts (user_id, kind, value_encrypted, value_hmac, value_hint) values ($1,'phone','v1:k:n:c:t',$2,'4321')`, [ulUser, sha256('g5-tel-cuenta')]);
const ulCopied = (await db.query(`insert into public.gym_members (gym_id, display_name, source) values ($1,'Sin teléfono','manual') returning id`, [gA])).rows[0].id;
const ulTok = (await as(U.ownerA, 'aal2', `select public.create_member_invite($1,$2) t`, [gA, ulCopied])).rows[0].t;
await as(ulUser, 'aal1', `select public.accept_member_invite($1)`, [ulTok]);
const ulFlag = async (id) => (await db.query(`select phone_from_account f from public.gym_members where id=$1`, [id])).rows[0].f;
ok((await ulFlag(ulCopied)) === true, 'aceptar la invitación marca que el teléfono de la ficha vino de la cuenta');
await db.query(`update public.user_contacts set value_hmac=$2 where user_id=$1`, [ulUser, sha256('g5-tel-nuevo')]);
await as(U.ownerA, 'aal2', `select public.unlink_gym_member($1,$2,null)`, [gA, ulCopied]);
const ulKept = (await db.query(`insert into public.gym_members (gym_id, user_id, display_name, phone_encrypted, phone_hmac, phone_hint, source)
  values ($1,$2,'Con teléfono','v1:k:n:c:t',$3,'4321','invite') returning id`, [gA, ulUser, sha256('g5-tel-nuevo')])).rows[0].id;
await as(U.ownerA, 'aal2', `select public.unlink_gym_member($1,$2,null)`, [gA, ulKept]);
const ulPhones = [];
for (const id of [ulCopied, ulKept]) {
  ulPhones.push((await db.query(`select user_id, phone_encrypted, phone_hmac, phone_hint, phone_from_account from public.gym_members where id=$1`, [id])).rows[0]);
}
ok(Object.entries(ulPhones[0]).every(([k, v]) => v === (k === 'phone_from_account' ? false : null)),
  'desvincular borra el teléfono que copió la cuenta, aunque la cuenta lo haya cambiado después');
ok(ulPhones[1].user_id === null && ulPhones[1].phone_hmac === sha256('g5-tel-nuevo') && ulPhones[1].phone_hint === '4321',
  'y deja el que cargó recepción aunque sea el mismo número de la cuenta');
ok((await db.query(`select metadata->'phone_cleared' c from public.audit_logs where action='member.unlink' order by occurred_at desc, id desc limit 2`)).rows
  .map((r) => r.c).sort().join() === 'false,true', 'la auditoría dice si se borró el teléfono');
// Si recepción corrige el número de una ficha cuyo teléfono vino de la cuenta, la marca se apaga.
await db.query(`update public.gym_members set user_id=$2, phone_encrypted='v1:k:n:c:t', phone_hmac=$3, phone_hint='4321', phone_from_account=true where id=$1`,
  [ulCopied, ulUser, sha256('g5-tel-nuevo')]);
await as(U.recA, 'aal2', `select public.set_gym_member_phone($1,$2,'v1:k:n:c:t',$3,'5555',true)`, [gA, ulCopied, sha256('g5-tel-recepcion')]);
ok((await ulFlag(ulCopied)) === false, 'si recepción cambia el teléfono, deja de contar como de la cuenta');
await db.query(`update public.user_contacts set value_hmac=$2 where user_id=$1`, [ulUser, sha256('g5-tel-cuenta')]);
const ulJoin = '00000000-0000-0000-0000-000000005003';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'g5-join@x.com',now())`, [ulJoin]);
await as(ulJoin, 'aal1', `select public.upsert_my_profile('g5-join',true,'t1','p1')`);
await db.query(`insert into public.user_contacts (user_id, kind, value_encrypted, value_hmac, value_hint) values ($1,'phone','v1:k:n:c:t',$2,'6789')`, [ulJoin, sha256('g5-tel-pedido')]);
await as(ulJoin, 'aal1', `select public.request_join($1,true)`, [second]);
const ulReq = (await db.query(`select id from public.gym_join_requests where gym_id=$1 and user_id=$2 and status='pending'`, [gA, ulJoin])).rows[0].id;
const ulNew = (await as(U.recA, 'aal2', `select public.resolve_join_request($1,$2,'approve') r`, [gA, ulReq])).rows[0].r.gym_member_id;
ok((await ulFlag(ulNew)) === true, 'la ficha que sale del pedido de alta marca que el teléfono vino de la cuenta');

// T18 · Importación de planilla
const previewRows = JSON.stringify([
  { row: 1, display_name: 'Importado Uno', phone_hmac: H('b'), phone_enc: 'v1:k:n:c:t', phone_hint: '1111' },
  { row: 2, display_name: '', phone_hmac: H('c'), phone_enc: 'v1:k:n:c:t', phone_hint: '2222' },
  { row: 3, display_name: 'Ya existe', phone_hmac: H('a'), phone_enc: 'v1:k:n:c:t', phone_hint: '1234' },
]);
const preview = (await as(U.recA, 'aal2', `select public.import_members_preview($1,$2::jsonb) r`, [gA, previewRows])).rows[0].r;
ok(preview.length === 3, 'la vista previa devuelve una fila por línea');
ok(preview[0].errors.length === 0, 'la fila válida no tiene errores');
ok(preview[1].errors.includes('nombre'), 'detecta el nombre vacío');
ok(preview[2].existing_member_id === m1id, 'detecta la coincidencia con una ficha existente');
ok((await db.query(`select count(*)::int n from public.gym_members where source='import'`)).rows[0].n === 0, 'la vista previa no escribe nada');
ok((await err(() => as(U.recA, 'aal2', `select public.import_members_preview($1,'[]'::jsonb)`, [gA])))?.includes('INVALID_INPUT'), 'rechaza un lote vacío');
ok((await err(() => as(invited, 'aal2', `select public.import_members_preview($1,$2::jsonb)`, [gA, previewRows])))?.includes('FORBIDDEN'), 'el entrenador no importa');

// P2-05 · Repetidos dentro del archivo: mismo resultado que antes, ahora con mapas.
const dupFileRows = JSON.stringify([
  { display_name: 'Uno', phone_hmac: H('1'), member_number: '700' },
  { display_name: 'Dos', phone_hmac: H('1'), email_hmac: H('2'), member_number: ' 0700 ' },
  { display_name: 'Tres', email_hmac: H('2') },
  { display_name: 'Cuatro', email_hmac: H('3'), member_number: '701' },
]);
const dupFilePreview = (await as(U.recA, 'aal2', `select public.import_members_preview($1,$2::jsonb) r`, [gA, dupFileRows])).rows[0].r;
ok(JSON.stringify(dupFilePreview.map((p) => p.dup_in_file_rows)) === '[[2],[1,3],[2],[]]', 'marca las filas repetidas por teléfono o email: ' + JSON.stringify(dupFilePreview.map((p) => p.dup_in_file_rows)));
ok(JSON.stringify(dupFilePreview.map((p) => p.errors)) === '[["numero_repetido"],["numero_repetido"],[],[]]', 'marca el número repetido en el archivo');
ok(JSON.stringify(dupFilePreview.map((p) => p.row)) === '[1,2,3,4]', 'sin "row" numera por posición');

// P2-07 · Tope diario y rastro sin datos personales. Se limpia el balde antes y después para no
// depender de (ni romper) las otras vistas previas que hace este mismo usuario.
const previewBucket = `import_preview:${U.recA}`;
await db.query(`delete from public.rate_limits where bucket=$1`, [previewBucket]);
const previewAuditsBefore = (await db.query(`select count(*)::int n from public.audit_logs where action='import.preview'`)).rows[0].n;
let previewOkCalls = 0;
for (let n = 0; n < 20; n++)
  if (!(await err(() => as(U.recA, 'aal2', `select public.import_members_preview($1,$2::jsonb)`, [gA, previewRows])))) previewOkCalls++;
ok(previewOkCalls === 20, 'la vista previa admite 20 llamadas por día: ' + previewOkCalls);
ok((await err(() => as(U.recA, 'aal2', `select public.import_members_preview($1,$2::jsonb)`, [gA, previewRows])))?.includes('RATE_LIMITED'), 'la llamada 21 del día choca con el tope');
const previewAudits = (await db.query(`select metadata, target_id, actor_id from public.audit_logs where action='import.preview' and gym_id=$1 order by occurred_at`, [gA])).rows;
ok(previewAudits.length - previewAuditsBefore === 20 && previewAudits.every((a) => Object.keys(a.metadata).join() === 'rows' && a.actor_id === U.recA) && previewAudits.at(-1).metadata.rows === 3, 'cada vista previa queda auditada solo con la cantidad de filas: ' + previewAudits.length);
await db.query(`delete from public.rate_limits where bucket=$1`, [previewBucket]);

const importId = '99999999-9999-4999-8999-999999999999';
const commitRows = JSON.stringify([
  { row: 1, display_name: 'Importado Uno', phone_hmac: H('b'), phone_enc: 'v1:k:n:c:t', phone_hint: '1111', decision: 'create' },
  { row: 2, display_name: 'Se omite', phone_hmac: H('c'), phone_enc: 'v1:k:n:c:t', phone_hint: '2222', decision: 'skip' },
  { row: 3, display_name: 'Ya existe', phone_hmac: H('a'), phone_enc: 'v1:k:n:c:t', phone_hint: '1234', decision: `link:${m1id}` },
]);
const committed = (await as(U.recA, 'aal2', `select public.import_members_commit($1,$2,$3::jsonb) r`, [gA, importId, commitRows])).rows[0].r;
ok(committed.created === 1 && committed.skipped === 1 && committed.linked === 1, 'crea, omite y vincula según la decisión: ' + JSON.stringify(committed));
const again = (await as(U.recA, 'aal2', `select public.import_members_commit($1,$2,$3::jsonb) r`, [gA, importId, commitRows])).rows[0].r;
ok(again.created === 1, 'confirmar dos veces devuelve el mismo resultado');
ok((await db.query(`select count(*)::int n from public.gym_members where source='import'`)).rows[0].n === 1, 'confirmar dos veces no duplica fichas');

// Con plan y "pagado hasta": crea la membresía y emite la cuota.
const withPlan = JSON.stringify([
  { row: 1, display_name: 'Con plan', phone_hmac: H('e'), phone_enc: 'v1:k:n:c:t', phone_hint: '3333',
    plan_id: plan, next_due_date: '2026-12-01', decision: 'create' },
]);
const importId2 = '88888888-8888-4888-8888-888888888888';
await as(U.recA, 'aal2', `select public.import_members_commit($1,$2,$3::jsonb)`, [gA, importId2, withPlan]);
const importedMember = (await db.query(`select id from public.gym_members where gym_id=$1 and display_name='Con plan'`, [gA])).rows[0].id;
ok((await db.query(`select start_date from public.memberships where gym_member_id=$1`, [importedMember])).rows[0].start_date.toISOString().slice(0, 10) === '2026-12-01', 'la membresía arranca en "pagado hasta"');

// Límite del plan: la ficha se crea igual y la fila queda limit_reached.
const planCode = (await db.query(`select plan_code from public.gym_saas_subscriptions where gym_id=$1`, [gA])).rows[0].plan_code;
await db.query(`update public.saas_plans set max_active_members=1 where code=$1`, [planCode]);
const overLimit = JSON.stringify([
  { row: 1, display_name: 'Pasado de límite', phone_hmac: H('f'), phone_enc: 'v1:k:n:c:t', phone_hint: '4444',
    plan_id: plan, next_due_date: '2026-12-01', decision: 'create' },
]);
const limited = (await as(U.recA, 'aal2', `select public.import_members_commit($1,$2,$3::jsonb) r`, [gA, '77777777-7777-4777-8777-777777777777', overLimit])).rows[0].r;
await db.query(`update public.saas_plans set max_active_members=null where code=$1`, [planCode]);
ok(limited.limit_reached === 1, 'la fila que supera el plan queda limit_reached');
ok((await db.query(`select count(*)::int n from public.gym_members where gym_id=$1 and display_name='Pasado de límite'`, [gA])).rows[0].n === 1, 'la ficha se crea igual sin membresía');

// T19 · Perfil: preferencias, push y verificación del teléfono en persona
await as(U.athlete, 'aal1', `select public.set_notification_preferences(false, true, false)`);
const prefs = (await db.query(`select email_enabled, push_enabled, motivation_enabled from public.notification_preferences where user_id=$1`, [U.athlete])).rows[0];
ok(prefs.email_enabled === false && prefs.push_enabled === true && prefs.motivation_enabled === false, 'guarda las preferencias de avisos');

await as(U.athlete, 'aal1', `select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/abc',repeat('B', 60),'auth-secreto-1')`);
ok((await db.query(`select count(*)::int n from public.push_subscriptions where user_id=$1`, [U.athlete])).rows[0].n === 1, 'guarda la suscripción push');
await as(U.ownerA, 'aal1', `select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/abc',repeat('C', 60),'auth-secreto-2')`);
ok((await db.query(`select user_id from public.push_subscriptions where endpoint='https://fcm.googleapis.com/fcm/send/abc'`)).rows[0].user_id === U.ownerA, 'el mismo endpoint cambia de dueño');
ok((await err(() => as(U.athlete, 'aal1', `select public.save_push_subscription('http://inseguro','x','y')`)))?.includes('INVALID_INPUT'), 'rechaza endpoints que no son https');
// 13/12 (20261213030002): cerrar sesión borra la suscripción de ese navegador, solo si es de quien cierra.
const pushOwner = async () => (await db.query(`select user_id from public.push_subscriptions where endpoint='https://fcm.googleapis.com/fcm/send/abc'`)).rows[0]?.user_id;
await as(U.athlete, 'aal1', `select public.delete_my_push_subscription('https://fcm.googleapis.com/fcm/send/abc')`);
ok((await pushOwner()) === U.ownerA, 'cerrar sesión no borra el endpoint que ya es de otra cuenta');
await as(U.ownerA, 'aal1', `select public.delete_my_push_subscription('https://fcm.googleapis.com/fcm/send/abc')`);
ok((await pushOwner()) === undefined, 'cerrar sesión borra la suscripción de ese navegador');
ok((await err(() => as(U.ownerA, 'aal1', `select public.delete_my_push_subscription('https://fcm.googleapis.com/fcm/send/abc')`))) === null,
  'sin suscripción, cerrar sesión no falla');
ok((await err(() => as(U.ownerA, 'aal1', `select public.delete_my_push_subscription('http://inseguro')`)))?.includes('INVALID_INPUT'),
  'el endpoint se valida');
// "Cerrar sesión en todos los dispositivos" borra todas las suscripciones de quien cierra, no las de otra cuenta.
await as(U.ownerA, 'aal1', `select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/t-celu',repeat('C', 60),'secreto-s1')`);
await as(U.ownerA, 'aal1', `select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/t-pc',repeat('C', 60),'secreto-s2')`);
await as(U.athlete, 'aal1', `select public.save_push_subscription('https://fcm.googleapis.com/fcm/send/t-otra',repeat('C', 60),'secreto-s3')`);
await as(U.ownerA, 'aal1', `select public.delete_my_push_subscriptions()`);
ok((await db.query(`select string_agg(endpoint, ',') e from public.push_subscriptions where endpoint like 'https://fcm.googleapis.com/fcm/send/t-%'`)).rows[0].e === 'https://fcm.googleapis.com/fcm/send/t-otra',
  'cerrar sesión en todos los dispositivos corta el push del celular y de la pc, y no el de otra cuenta');
await as(U.athlete, 'aal1', `select public.delete_my_push_subscriptions()`);

ok((await err(() => as(invited, 'aal2', `select public.verify_member_phone_in_person($1,$2)`, [gA, m1id])))?.includes('FORBIDDEN'), 'el entrenador no verifica teléfonos');
await as(U.recA, 'aal2', `select public.verify_member_phone_in_person($1,$2)`, [gA, m1id]);
const verified = (await db.query(`select verified_at, verification_method from public.user_contacts where user_id=$1 and kind='phone'`, [U.athlete])).rows[0];
ok(!!verified.verified_at && verified.verification_method === 'staff_in_person', 'la recepción verifica el teléfono en persona');
ok((await db.query(`select count(*)::int n from public.audit_logs where action='contact.verify_in_person'`)).rows[0].n === 1, 'la verificación queda auditada');
ok((await err(() => as(U.recA, 'aal2', `select public.verify_member_phone_in_person($1,$2)`, [gA, r11.gym_member_id])))?.includes('INVALID_INPUT'), 'sin teléfono cargado no se puede verificar');

// El mismo número ya verificado en otra cuenta no se puede verificar de nuevo.
await as(joiner3, 'aal1', `select public.set_my_phone('v1:k:n:c:t',$1,'5678')`, [H('7')]);
await db.query(`update public.user_contacts set verified_at=now(), verification_method='staff_in_person' where user_id=$1 and kind='phone'`, [joiner3]);
await as(joiner2, 'aal1', `select public.set_my_phone('v1:k:n:c:t',$1,'5678')`, [H('7')]);
ok((await err(() => as(U.recA, 'aal2', `select public.verify_member_phone_in_person($1,$2)`, [gA, r11.gym_member_id])))?.includes('PHONE_TAKEN'), 'teléfono verificado en otra cuenta da PHONE_TAKEN');
// 13/12 (20261213030001): el dueño quita la verificación en persona que hizo su gimnasio; la de otro, no.
const clearPhone = (user, gym, member) => as(user, 'aal2', `select public.clear_member_phone_verification($1,$2)`, [gym, member]);
ok((await err(() => clearPhone(U.ownerA, gA, r11.gym_member_id)))?.includes('PHONE_NOT_VERIFIED_HERE'),
  'una verificación que no hizo este gimnasio no se quita');
const athHmac = (await db.query(`select value_hmac h from public.user_contacts where user_id=$1 and kind='phone'`, [U.athlete])).rows[0].h;
await db.query(`update public.user_contacts set value_hmac=$2 where user_id=$1 and kind='phone'`, [joiner2, athHmac]);
ok((await err(() => as(U.recA, 'aal2', `select public.verify_member_phone_in_person($1,$2)`, [gA, r11.gym_member_id])))?.includes('PHONE_TAKEN'),
  'el número que la recepción verificó en otra cuenta traba al dueño real');
ok((await err(() => clearPhone(U.recA, gA, m1id)))?.includes('FORBIDDEN'), 'la recepción no quita verificaciones');
ok((await err(() => clearPhone(invited, gA, m1id)))?.includes('FORBIDDEN'), 'el entrenador tampoco');
ok((await err(() => clearPhone(U.ownerB, gA, m1id)))?.includes('FORBIDDEN'), 'el dueño de otro gimnasio no la quita');
// A esta altura B ya no admite cambios: cualquiera de los dos rechazos sirve; pgTAP 69 prueba NOT_FOUND con B activo.
ok(/NOT_FOUND|GYM_NOT_WRITABLE/.test(await err(() => clearPhone(U.ownerB, gB, m1id))), 'ni pasando la ficha de A como si fuera de su gimnasio');
await db.query(`update public.user_contacts set verification_method='sms_otp' where user_id=$1 and kind='phone'`, [U.athlete]);
ok((await err(() => clearPhone(U.ownerA, gA, m1id)))?.includes('PHONE_NOT_VERIFIED_HERE'), 'la que hizo la persona sola no se quita');
await db.query(`update public.user_contacts set verification_method='staff_in_person' where user_id=$1 and kind='phone'`, [U.athlete]);
// Desde la ficha del dueño real del número (la que da PHONE_TAKEN) se quita la de la otra cuenta.
await clearPhone(U.ownerA, gA, r11.gym_member_id);
ok((await db.query(`select verified_at from public.user_contacts where user_id=$1 and kind='phone'`, [U.athlete])).rows[0].verified_at === null,
  'el dueño quita la verificación de la otra cuenta');
const unverifyLog = (await db.query(`select target_id, metadata from public.audit_logs where action='contact.unverify_in_person'`)).rows;
ok(unverifyLog.length === 1 && unverifyLog[0].target_id === m1id && unverifyLog[0].metadata.requested_from === r11.gym_member_id,
  'queda auditado con UUIDs: la ficha verificada y desde cuál se pidió');
await as(U.recA, 'aal2', `select public.verify_member_phone_in_person($1,$2)`, [gA, r11.gym_member_id]);
ok(!!(await db.query(`select verified_at from public.user_contacts where user_id=$1 and kind='phone'`, [joiner2])).rows[0].verified_at,
  'después, el dueño real del número queda con su teléfono verificado');
// Y desde la ficha de la cuenta verificada, la propia.
await clearPhone(U.ownerA, gA, r11.gym_member_id);
ok((await db.query(`select verified_at from public.user_contacts where user_id=$1 and kind='phone'`, [joiner2])).rows[0].verified_at === null,
  'el dueño quita la verificación de la ficha que abrió');
ok((await err(() => clearPhone(U.ownerA, gA, r11.gym_member_id)))?.includes('PHONE_NOT_VERIFIED_HERE'), 'sin verificación no hay nada que quitar');
await as(U.recA, 'aal2', `select public.verify_member_phone_in_person($1,$2)`, [gA, m1id]);
await db.query(`update public.user_contacts set value_hmac=$2 where user_id=$1 and kind='phone'`, [joiner2, H('7')]);
const unlinked = (await db.query(`select id from public.gym_members where gym_id=$1 and display_name='Importado Uno'`, [gA])).rows[0].id;
ok((await err(() => as(U.recA, 'aal2', `select public.verify_member_phone_in_person($1,$2)`, [gA, unlinked])))?.includes('INVALID_INPUT'), 'ficha sin cuenta no se puede verificar');
// Revisión 21/11 (20261209050005): cambiar un teléfono ya cargado pide haber entrado con contraseña hace menos de 5 minutos.
const phoneAs = (amr, hmac) => err(() => db.transaction(async (tx) => {
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: ulUser, aal: 'aal1', role: 'authenticated', amr })]);
  await tx.query(`set local role authenticated`);
  return tx.query(`select public.set_my_phone('v1:k:n:c:t',$1,'9012')`, [hmac]);
}));
const phoneOf = async () => (await db.query(`select value_hmac h from public.user_contacts where user_id=$1 and kind='phone'`, [ulUser])).rows[0].h;
const nowS = Math.floor(Date.now() / 1000);
ok((await phoneAs(undefined, H('8')))?.includes('REAUTH_REQUIRED'), 'cambiar el teléfono llamando directo a la RPC, sin contraseña reciente, se rechaza');
ok((await phoneAs([{ method: 'password', timestamp: nowS - 3600 }], H('8')))?.includes('REAUTH_REQUIRED'), 'una contraseña de hace una hora no alcanza');
ok((await phoneAs([{ method: 'totp', timestamp: nowS }, 'password', { method: 'password', timestamp: 'ayer' }], H('8')))?.includes('REAUTH_REQUIRED'),
  'ni otro factor ni un claim mal formado cuentan como contraseña');
ok((await phoneOf()) === sha256('g5-tel-cuenta'), 'y el teléfono no cambió');
ok((await phoneAs(undefined, sha256('g5-tel-cuenta'))) === null, 'volver a guardar el mismo número no pide la contraseña');
ok((await phoneAs([{ method: 'password', timestamp: nowS - 10 }], H('8'))) === null && (await phoneOf()) === H('8'),
  'con la contraseña recién verificada, el teléfono cambia');

// T30 · Planes y aumento programado (8% con redondeo a 100)
const plan2 = (await as(U.ownerA, 'aal2', `select public.create_gym_plan($1,'Trimestral',null,'month',3,'start_date',null,30000,current_date - 30) id`, [gA])).rows[0].id;
ok(!!plan2, 'dueño crea un plan con su primer precio');
ok((await err(() => as(U.ownerA, 'aal2', `select public.create_gym_plan($1,'Malo',null,'mes',1,'start_date',null,100,current_date)`, [gA])))?.includes('INVALID_INPUT'), 'rechaza el período inválido');
ok((await err(() => as(U.recA, 'aal2', `select public.create_gym_plan($1,'X',null,'month',1,'start_date',null,100,current_date)`, [gA])))?.includes('FORBIDDEN'), 'la recepción no crea planes');
ok((await err(() => as(U.ownerA, 'aal2', `select public.set_plan_price($1,$2,35000,current_date - 1)`, [gA, plan2])))?.includes('INVALID_INPUT'), 'el precio retroactivo se rechaza');

const inc = (await as(U.ownerA, 'aal2', `select public.schedule_price_increase($1,array[$2]::uuid[],8,current_date + 30,100,false) r`, [gA, plan2])).rows[0].r;
ok(Number(inc[0].old_amount) === 30000 && Number(inc[0].new_amount) === 32400, 'aumento del 8% con redondeo a 100: ' + JSON.stringify(inc));
const future = (await db.query(`select id, amount from public.gym_plan_prices where plan_id=$1 and valid_from=current_date + 30`, [plan2])).rows[0];
ok(!!future, 'guarda el precio futuro');
await as(U.ownerA, 'aal2', `select public.cancel_scheduled_price($1,$2)`, [gA, future.id]);
ok((await db.query(`select count(*)::int n from public.gym_plan_prices where id=$1`, [future.id])).rows[0].n === 0, 'cancela un precio futuro que nadie usó');
ok((await err(() => as(U.ownerB, 'aal2', `select public.set_plan_price($1,$2,999,current_date)`, [gA, plan2])))?.includes('FORBIDDEN'), 'B no toca los planes de A');
// Auditoría 4, B25: el precio de hoy borra el aumento programado; si no, las cuotas bajan de precio al llegar esa fecha.
await as(U.ownerA, 'aal2', `select public.schedule_price_increase($1,array[$2]::uuid[],8,current_date + 30,100,false)`, [gA, plan2]);
const todayPrice = (await as(U.ownerA, 'aal2', `select public.set_plan_price($1,$2,35000,current_date) id`, [gA, plan2])).rows[0].id;
ok((await db.query(`select count(*)::int n from public.gym_plan_prices where plan_id=$1 and valid_from > current_date`, [plan2])).rows[0].n === 0, 'el precio de hoy borra el aumento programado de ese plan');
ok((await db.query(`select metadata->>'scheduled_cancelled' n from public.audit_logs where action='plan.price_set' and target_id=$1`, [todayPrice])).rows[0].n === '1', 'y la auditoría dice cuántos borró');

// T31 · Membresías: pausa y baja
const msImported = (await db.query(`select id from public.memberships where gym_id=$1 and status='active' limit 1`, [gA])).rows[0].id;
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date - 1,current_date + 10)`, [gA, msImported])))?.includes('INVALID_INPUT'), 'la pausa no puede empezar antes de hoy');
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date,current_date + 200)`, [gA, msImported])))?.includes('INVALID_INPUT'), 'la pausa no puede durar más de 180 días');
// Pausas de 60 días: una más corta que la mitad del período se rechaza si adentro cae una renovación (A4, más abajo).
await as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date + 10,current_date + 70)`, [gA, msImported]);
ok((await db.query(`select paused_from from public.memberships where id=$1`, [msImported])).rows[0].paused_from !== null, 'programa la pausa');
// Revisión A4: pisar una pausa programada dejaba anulada para siempre la cuota que anuló; se reanuda primero.
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date + 30,current_date + 90)`, [gA, msImported])))?.includes('ALREADY_EXISTS'), 'una pausa programada no se pisa');
ok((await db.query(`select paused_from = current_date + 10 as ok from public.memberships where id=$1`, [msImported])).rows[0].ok === true, 'y queda la que estaba');
await as(U.recA, 'aal2', `select public.clear_membership_pause($1,$2)`, [gA, msImported]);
ok((await db.query(`select paused_from from public.memberships where id=$1`, [msImported])).rows[0].paused_from === null, 'reanuda la membresía');
// Auditoría 4, A4: el período que empieza dentro de la pausa no se cobra, así que la pausa dura al menos la mitad de ese período.
const pausable = async (name, planId) => {
  const member = (await db.query(`insert into public.gym_members (gym_id, display_name, source, status) values ($1,$2,'manual','active') returning id`, [gA, name])).rows[0].id;
  return (await as(U.recA, 'aal2', `select public.create_membership($1,$2,$3,current_date) id`, [gA, member, planId])).rows[0].id;
};
const msQuarter = await pausable('Pausa trimestral', plan2);
const msMonth = await pausable('Pausa mensual', plan);
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date,current_date + 15)`, [gA, msQuarter])))?.includes('PAUSE_TOO_SHORT'), 'trimestral: 15 días de pausa sobre la renovación no regalan el trimestre');
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date,current_date + 1)`, [gA, msMonth])))?.includes('PAUSE_TOO_SHORT'), 'una pausa de un día sobre la renovación se rechaza');
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date + 3,current_date + 4)`, [gA, msMonth]))) === null, 'una pausa corta que no toca ninguna renovación pasa');
await as(U.recA, 'aal2', `select public.clear_membership_pause($1,$2)`, [gA, msMonth]);
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date,current_date + 20)`, [gA, msMonth]))) === null, 'mensual: 20 días de pausa que contienen la renovación pasan');
ok((await db.query(`select (metadata->>'from')::date = current_date and (metadata->>'until')::date = current_date + 20 as ok from public.audit_logs
  where action='membership.pause' and target_id=$1 order by id desc limit 1`, [msMonth])).rows[0].ok === true, 'la auditoría de la pausa guarda desde y hasta');
await as(U.recA, 'aal2', `select public.clear_membership_pause($1,$2)`, [gA, msMonth]);
// Revisión A4: el pase libre se puede quitar, así que el período que tapa también cuenta para la pausa corta.
const msFree = await pausable('Pausa con pase', plan);
await as(U.ownerA, 'aal2', `select public.grant_free_pass($1,$2,current_date,1)`, [gA, msFree]);
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date,current_date + 1)`, [gA, msFree])))?.includes('PAUSE_TOO_SHORT'), 'una pausa de un día sobre un período con pase libre se rechaza');

const msCancel = (await db.query(`select ms.id from public.memberships ms where ms.gym_id=$1 and ms.status='active'
  and not exists (select 1 from public.payment_allocations pa join public.invoices i on i.id = pa.invoice_id where i.membership_id = ms.id) limit 1`, [gA])).rows[0].id;
const beforeCancel = (await db.query(`select count(*)::int n from public.invoices where membership_id=$1`, [msCancel])).rows[0].n;
ok((await err(() => as(U.recA, 'aal2', `select public.cancel_membership($1,$2,current_date,'no')`, [gA, msCancel])))?.includes('INVALID_INPUT'), 'la baja pide un motivo');
await as(U.recA, 'aal2', `select public.cancel_membership($1,$2,current_date,'${ENC("se mudó")}')`, [gA, msCancel]);
ok((await db.query(`select status from public.memberships where id=$1`, [msCancel])).rows[0].status === 'ended', 'la baja con fecha de hoy termina la membresía');
ok((await db.query(`select count(*)::int n from public.invoices where membership_id=$1`, [msCancel])).rows[0].n === beforeCancel, 'las cuotas ya emitidas no se borran');
// Una cuota desde la fecha de baja con pagos vivos frena la baja: si no, queda abierta para siempre y se lleva los pagos siguientes.
const msPaid = (await db.query(`select i.membership_id as id from public.invoices i join public.memberships ms on ms.id = i.membership_id
  where ms.gym_id=$1 and ms.status='active' and i.voided_at is null and i.period_start >= current_date
    and exists (select 1 from public.payment_allocations pa where pa.invoice_id = i.id
                  and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)) limit 1`, [gA])).rows[0];
if (msPaid) {
  ok((await err(() => as(U.recA, 'aal2', `select public.cancel_membership($1,$2,current_date,'${ENC("se mudó")}')`, [gA, msPaid.id])))?.includes('INVOICE_HAS_PAYMENTS'), 'la baja no deja viva una cuota posterior con pagos');
  // Después de esa cuota sí (y el aviso de abajo le llega: tiene cuenta).
  await as(U.recA, 'aal2', `select public.cancel_membership($1,$2,current_date + 1,'${ENC("se mudó")}')`, [gA, msPaid.id]);
} else { ok(false, 'falta una cuota de hoy en adelante con pagos para probar la baja'); }
ok((await db.query(`select count(*)::int n from public.notification_deliveries where template='membership_cancelled.v1'`)).rows[0].n >= 1, 'avisa al socio de la baja');
ok((await err(() => as(U.ownerB, 'aal2', `select public.cancel_membership($1,$2,current_date,'x')`, [gA, msCancel])))?.includes('FORBIDDEN'), 'B no da de baja membresías ajenas');
// Revisión 21/11: una cuota que se pagó sola con saldo a favor no frena la baja; esa plata vuelve a saldo a favor.
const creditMember = (await db.query(`insert into public.gym_members (gym_id, display_name, source, status) values ($1,'Saldo a favor','manual','active') returning id`, [gA])).rows[0].id;
await as(U.recA, 'aal2', `select public.register_payment($1,$2,50000,'cash',now(),gen_random_uuid())`, [gA, creditMember]);
const creditMs = (await as(U.recA, 'aal2', `select public.create_membership($1,$2,$3,current_date) id`, [gA, creditMember, plan])).rows[0].id;
ok((await db.query(`select status from public.invoice_balances where membership_id=$1`, [creditMs])).rows[0].status === 'paid', 'el saldo a favor paga solo la cuota del alta');
await as(U.recA, 'aal2', `select public.cancel_membership($1,$2,current_date,'${ENC("se arrepintió")}')`, [gA, creditMs]);
const creditAfter = (await db.query(`select (select status from public.invoice_balances where membership_id=$1) st,
  (select credit::text from public.member_credits where gym_member_id=$2) credit,
  (select count(*)::int from public.payment_allocations pa join public.invoices i on i.id = pa.invoice_id where pa.amount < 0 and i.voided_at is null) loose`, [creditMs, creditMember])).rows[0];
ok(creditAfter.st === 'void' && creditAfter.credit === '50000.00' && creditAfter.loose === 0, 'la baja anula esa cuota y devuelve la plata a saldo a favor: ' + JSON.stringify(creditAfter));
// Hallazgo «Tiene pagos» (20261211000005): la pausa y el pase libre usan la misma regla que la baja. Al reanudar o
// quitar el pase, la cuota revivida se vuelve a pagar con el saldo (o queda abierta y se puede anular).
const creditCase = async (name, planId = plan) => {
  const member = (await db.query(`insert into public.gym_members (gym_id, display_name, source, status) values ($1,$2,'manual','active') returning id`, [gA, name])).rows[0].id;
  await as(U.recA, 'aal2', `select public.register_payment($1,$2,30000,'cash',now(),gen_random_uuid())`, [gA, member]);
  const ms = (await as(U.recA, 'aal2', `select public.create_membership($1,$2,$3,current_date) id`, [gA, member, planId])).rows[0].id;
  return { member, ms };
};
const creditState = async ({ member, ms }) => (await db.query(`select (select status from public.invoice_balances where membership_id=$2) st,
  (select credit::text from public.member_credits where gym_member_id=$1) credit,
  (select sum(amount) from public.payments where gym_member_id=$1)
    = coalesce((select sum(paid) from public.invoice_balances where gym_member_id=$1 and status <> 'void'),0)
    + coalesce((select credit from public.member_credits where gym_member_id=$1),0) books`, [member, ms])).rows[0];
const crP = await creditCase('Pausa con saldo');
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date,current_date + 20)`, [gA, crP.ms]))) === null, 'la cuota pagada sola con saldo a favor no frena la pausa');
let credSt = await creditState(crP);
ok(credSt.st === 'void' && credSt.credit === '30000.00' && credSt.books, 'la pausa anula esa cuota y devuelve la plata a saldo a favor: ' + JSON.stringify(credSt));
await as(U.recA, 'aal2', `select public.clear_membership_pause($1,$2)`, [gA, crP.ms]);
credSt = await creditState(crP);
ok(credSt.st === 'paid' && credSt.credit === '0.00' && credSt.books, 'al reanudar, la cuota revivida se vuelve a pagar con el saldo: ' + JSON.stringify(credSt));
const crF = await creditCase('Pase con saldo');
ok((await err(() => as(U.ownerA, 'aal2', `select public.grant_free_pass($1,$2,current_date,1)`, [gA, crF.ms]))) === null, 'tampoco frena el pase libre');
credSt = await creditState(crF);
ok(credSt.st === 'void' && credSt.credit === '30000.00' && credSt.books, 'el pase anula esa cuota y devuelve la plata: ' + JSON.stringify(credSt));
await as(U.ownerA, 'aal2', `select public.end_free_pass($1,$2)`, [gA, crF.ms]);
credSt = await creditState(crF);
ok(credSt.st === 'paid' && credSt.credit === '0.00' && credSt.books, 'al quitar el pase, la cuota revivida se vuelve a pagar: ' + JSON.stringify(credSt));
// Sin saldo al reanudar (lo usó otra cuota), la revivida queda abierta con +X y -X y se puede anular.
const crV = await creditCase('Revive sin saldo');
await as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date,current_date + 20)`, [gA, crV.ms]);
await as(U.recA, 'aal2', `select public.create_membership($1,$2,$3,current_date)`, [gA, crV.member, plan2]);
await as(U.recA, 'aal2', `select public.clear_membership_pause($1,$2)`, [gA, crV.ms]);
credSt = await creditState(crV);
ok(credSt.st === 'open' && credSt.credit === '0.00' && credSt.books, 'sin saldo, la cuota revivida queda pendiente: ' + JSON.stringify(credSt));
const cvInv = (await db.query(`select id from public.invoices where membership_id=$1`, [crV.ms])).rows[0].id;
ok((await err(() => as(U.ownerA, 'aal2', `select public.void_invoice($1,$2,'${ENC("no se cobra")}')`, [gA, cvInv]))) === null, 'y se puede anular: lo imputado neto es cero');
// Con un pago cargado a mano para esa cuota, las dos siguen frenando.
const cmMember = (await db.query(`insert into public.gym_members (gym_id, display_name, source, status) values ($1,'Pagó a mano','manual','active') returning id`, [gA])).rows[0].id;
const cmMs = (await as(U.recA, 'aal2', `select public.create_membership($1,$2,$3,current_date) id`, [gA, cmMember, plan])).rows[0].id;
await as(U.recA, 'aal2', `select public.register_payment($1,$2,30000,'cash',now(),gen_random_uuid())`, [gA, cmMember]);
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date,current_date + 20)`, [gA, cmMs])))?.includes('INVOICE_HAS_PAYMENTS'), 'la pausa frena con un pago cargado a mano');
ok((await err(() => as(U.ownerA, 'aal2', `select public.grant_free_pass($1,$2,current_date,1)`, [gA, cmMs])))?.includes('INVOICE_HAS_PAYMENTS'), 'el pase libre también');
ok((await db.query(`select count(*)::int n from (select 1 from public.payment_allocations group by payment_id, invoice_id having sum(amount) < 0) x`)).rows[0].n === 0,
  'ningún pago queda con imputación neta negativa en una cuota');
// Auditoría 4: adelantar una baja programada vuelve a avisar (la clave del aviso lleva la fecha); repetir la misma fecha no duplica.
const noticeMember = (await db.query(`insert into public.gym_members (gym_id, display_name, email_encrypted, email_hmac, email_hint, source, status)
  values ($1,'Baja adelantada','v1:x',$2,'b•••@mail.com','manual','active') returning id`, [gA, createHash('sha256').update('baja-adelantada').digest('hex')])).rows[0].id;
const noticeMs = (await as(U.recA, 'aal2', `select public.create_membership($1,$2,$3,current_date) id`, [gA, noticeMember, plan])).rows[0].id;
const cancelNotices = async () => (await db.query(`select count(*)::int n from public.notification_deliveries where gym_member_id=$1 and template='membership_cancelled.v1'`, [noticeMember])).rows[0].n;
await as(U.recA, 'aal2', `select public.cancel_membership($1,$2,current_date + 40,'${ENC("se muda en un mes")}')`, [gA, noticeMs]);
await as(U.recA, 'aal2', `select public.cancel_membership($1,$2,current_date + 20,'${ENC("se muda antes")}')`, [gA, noticeMs]);
ok((await cancelNotices()) === 2, 'adelantar la baja le vuelve a avisar al socio');
await as(U.recA, 'aal2', `select public.cancel_membership($1,$2,current_date + 20,'${ENC("se muda antes")}')`, [gA, noticeMs]);
ok((await cancelNotices()) === 2, 'repetir la misma fecha no duplica el aviso');

// T32 · Cuotas: descuento, corrección y anulación
const invRow = (await db.query(`select invoice_id from public.invoice_balances where gym_id=$1 and status in ('open','partial') order by due_date limit 1`, [gA])).rows[0];
await as(U.ownerA, 'aal2', `select public.add_invoice_adjustment($1,$2,'discount',-1000,'${ENC("descuento del mes")}')`, [gA, invRow.invoice_id]);
ok((await db.query(`select count(*)::int n from public.invoice_adjustments where invoice_id=$1 and kind='discount'`, [invRow.invoice_id])).rows[0].n === 1, 'aplica un descuento');
ok((await err(() => as(U.ownerA, 'aal2', `select public.add_invoice_adjustment($1,$2,'discount',-999999,'${ENC("error")}')`, [gA, invRow.invoice_id])))?.includes('DISCOUNT_EXCEEDS_BALANCE'), 'el descuento no puede superar el saldo');
ok((await err(() => as(U.ownerA, 'aal2', `select public.add_invoice_adjustment($1,$2,'discount',100,'${ENC("error")}')`, [gA, invRow.invoice_id])))?.includes('INVALID_INPUT'), 'un descuento positivo se rechaza');
// Auditoría 4: menos de un centavo, más de dos decimales o un monto enorme daban el error crudo de Postgres (o se redondeaban).
for (const bad of ['0.004', '-0.004', '100.005', '99999999999'])
  ok((await err(() => as(U.ownerA, 'aal2', `select public.add_invoice_adjustment($1,$2,'correction',$3,'${ENC("error")}')`, [gA, invRow.invoice_id, bad])))?.includes('INVALID_INPUT'), 'un ajuste de ' + bad + ' se rechaza con INVALID_INPUT');
ok((await err(() => as(U.recA, 'aal2', `select public.add_invoice_adjustment($1,$2,'correction',100,'${ENC("error")}')`, [gA, invRow.invoice_id])))?.includes('FORBIDDEN'), 'la recepción no ajusta cuotas');
ok((await db.query(`select count(*)::int n from public.audit_logs where action='invoice.adjust' and metadata ? 'amount'`)).rows[0].n === 0, 'la auditoría no guarda montos');

const freeInv = (await db.query(`select i.id from public.invoices i where i.gym_id=$1 and i.voided_at is null and not exists (select 1 from public.payment_allocations pa where pa.invoice_id=i.id) limit 1`, [gA])).rows[0];
if (freeInv) {
  await as(U.ownerA, 'aal2', `select public.void_invoice($1,$2,'${ENC("cargada por error")}')`, [gA, freeInv.id]);
  ok((await db.query(`select voided_at from public.invoices where id=$1`, [freeInv.id])).rows[0].voided_at !== null, 'anula una cuota sin pagos');
} else { ok(false, 'falta una cuota sin pagos para probar void_invoice'); }

const paidInv = (await db.query(`select pa.invoice_id as id from public.payment_allocations pa
  where pa.gym_id=$1 and not exists (select 1 from public.payment_voids v where v.payment_id = pa.payment_id)
    and not exists (select 1 from public.invoices i where i.id = pa.invoice_id and i.voided_at is not null) limit 1`, [gA])).rows[0];
if (paidInv) {
  ok((await err(() => as(U.ownerA, 'aal2', `select public.void_invoice($1,$2,'${ENC("motivo de prueba")}')`, [gA, paidInv.id])))?.includes('INVOICE_HAS_PAYMENTS'), 'no se anula una cuota con pagos');
} else { ok(false, 'falta una cuota con pagos vivos para probar INVOICE_HAS_PAYMENTS'); }

// T34 · Avisos: marcar como leídos
ok((await as(U.athlete, 'aal1', `select public.mark_notifications_read(null) r`)).rows[0].r >= 1, 'marca sus avisos como leídos');
ok((await as(U.athlete, 'aal1', `select public.mark_notifications_read(null) r`)).rows[0].r === 0, 'no vuelve a marcarlos');
await as(U.athlete, 'aal1', `select public.mark_notifications_read(null)`);
ok((await db.query(`select count(*)::int n from public.notifications where read_at is not null`)).rows[0].n > 0, 'quedan con fecha de lectura');

// T36 · Apto físico
ok((await err(() => as(U.recA, 'aal2', `select public.record_medical_clearance($1,$2,null,null,null)`, [gA, m1id])))?.includes('INVALID_INPUT'), 'el apto necesita vencimiento');
ok((await err(() => as(U.recA, 'aal2', `select public.record_medical_clearance($1,$2,current_date,current_date + 30,'ruta-invalida')`, [gA, m1id])))?.includes('INVALID_INPUT'), 'rechaza una ruta de archivo inválida');
await as(U.recA, 'aal2', `select public.record_medical_clearance($1,$2,current_date,current_date + 365,null)`, [gA, m1id]);
ok((await db.query(`select count(*)::int n from public.medical_clearances where gym_member_id=$1`, [m1id])).rows[0].n === 1, 'la recepción registra el apto');
ok((await as(U.recA, 'aal2', `select public.get_gym_member($1,$2) r`, [gA, m1id])).rows[0].r.medical_valid === true, 'la ficha queda con apto vigente');
ok((await err(() => as(U.recA, 'aal2', `select public.get_medical_file_path($1,$2)`, [gA, m1id])))?.includes('FORBIDDEN'), 'la recepción no abre el archivo');
ok((await err(() => as(U.ownerA, 'aal2', `select public.get_medical_file_path($1,$2)`, [gA, m1id])))?.includes('NOT_FOUND'), 'sin archivo cargado no hay nada que abrir');
ok((await db.query(`select count(*)::int n from public.audit_logs where action='medical.record'`)).rows[0].n === 1, 'el alta del apto queda auditada');

const aptoPath = `${gA}/${m1id}/11111111-1111-1111-1111-111111111111.bin`;
await as(U.recA, 'aal2', `select public.record_medical_clearance($1,$2,current_date,current_date + 60,$3)`, [gA, m1id, aptoPath]);
ok((await as(U.ownerA, 'aal2', `select public.get_medical_file_path($1,$2) r`, [gA, m1id])).rows[0].r === aptoPath, 'el dueño obtiene la ruta del archivo del apto');
ok((await db.query(`select count(*)::int n from public.audit_logs where action='medical.file_open'`)).rows[0].n === 1, 'abrir el archivo queda auditado');
// Auditoría 4 (B18 · 20261209050006): vale el último apto cargado, como en el kiosco. Uno viejo con la fecha mal
// (vence en 10 años) y después el bueno, ya vencido: ficha, lista y filtro dicen lo mismo que el kiosco.
const aptoM = (await db.query(`insert into public.gym_members (gym_id, display_name, source) values ($1,'Dos Aptos','manual') returning id`, [gA])).rows[0].id;
await db.query(`insert into public.medical_clearances (gym_id, gym_member_id, expires_on, uploaded_by, created_at) values
  ($1,$2,current_date + 3650,$3,now() - interval '2 days'), ($1,$2,current_date - 1,$3,now() - interval '1 day')`, [gA, aptoM, U.recA]);
const aptoState = async () => {
  const ficha = (await as(U.ownerA, 'aal2', `select public.get_gym_member($1,$2) r`, [gA, aptoM])).rows[0].r;
  const list = async (user, filter) => (await as(user, 'aal2', `select public.search_gym_members($1,'Dos Aptos',null,'active',30,0,$2) r`, [gA, filter])).rows[0].r;
  const kiosk = (await db.query(`select private.medical_valid($1) v, (current_date - 1)::text ayer, (current_date + 20)::text pronto`, [aptoM])).rows[0];
  return { ficha, kiosk, row: (await list(U.recA, null))[0], owner: (await list(U.ownerA, 'apto')).length, rec: (await list(U.recA, 'apto')).length };
};
let aptoS = await aptoState();
ok(aptoS.kiosk.v === false && aptoS.ficha.medical_valid === false && aptoS.row.medical_valid === false,
  'con un apto viejo de fecha lejana y uno nuevo vencido, ficha y lista dicen vencido como el kiosco');
ok(aptoS.ficha.medical_expires_on === aptoS.kiosk.ayer, 'el dueño ve el vencimiento del último apto, no el más lejano: ' + aptoS.ficha.medical_expires_on);
ok(aptoS.owner === 1 && aptoS.rec === 1, 'y el filtro «apto» lo trae');
// Se corrige cargando otro: vence en 20 días (recepción ya no lo ve en el filtro; el dueño sí, por los 30 días).
await db.query(`insert into public.medical_clearances (gym_id, gym_member_id, expires_on, uploaded_by) values ($1,$2,current_date + 20,$3)`, [gA, aptoM, U.recA]);
aptoS = await aptoState();
ok(aptoS.kiosk.v === true && aptoS.ficha.medical_valid === true && aptoS.row.medical_valid === true && aptoS.ficha.medical_expires_on === aptoS.kiosk.pronto,
  'cargando uno nuevo vigente, todos pasan a vigente con su fecha');
ok(aptoS.owner === 1 && aptoS.rec === 0, 'el filtro «apto» conserva los 30 días de aviso del dueño');

// T37 · Morosos y socios en riesgo
const owedMember = (await db.query(`select m.id, ms.id as membership_id from public.gym_members m
  join public.memberships ms on ms.gym_member_id = m.id and ms.gym_id = m.gym_id
 where m.gym_id = $1 and ms.status = 'active' and ms.cancel_effective_date is null limit 1`, [gA])).rows[0];
const anyPrice = (await db.query(`select id from public.gym_plan_prices where gym_id=$1 order by created_at limit 1`, [gA])).rows[0].id;
await db.query(`insert into public.invoices
  (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date, amount, currency, plan_price_id)
  values ($1,$2,$3,99,current_date - 100,current_date - 70,current_date - 70,5000,'ARS',$4)`,
  [gA, owedMember.id, owedMember.membership_id, anyPrice]);

const debt = (await as(U.recA, 'aal2', `select public.list_debtors($1) r`, [gA])).rows[0].r;
const owedSql = (await db.query(`select coalesce(sum(b.balance),0)::numeric(12,2)::text s
    from public.invoice_balances b
    join public.gym_members m on m.id = b.gym_member_id
   where b.gym_id=$1 and b.status in ('open','partial') and b.due_date < private.gym_today($1) and m.status='active'`,
  [gA])).rows[0].s;
ok(debt.overdue_total === owedSql, 'el total de morosos coincide con la suma de los saldos vencidos');
ok(debt.items.some((row) => row.gym_member_id === owedMember.id), 'el socio con cuota vencida aparece en la lista');
ok(debt.items.every((row, i, all) => i === 0 || all[i - 1].days_overdue >= row.days_overdue), 'morosos ordenados por días de atraso');
ok((await as(U.ownerA, 'aal2', `select public.list_debtors($1) r`, [gA])).rows[0].r.members === debt.members, 'el dueño ve la misma lista');
ok((await err(() => as(invited, 'aal2', `select public.list_debtors($1)`, [gA])))?.includes('FORBIDDEN'), 'el entrenador no ve morosos');
ok((await err(() => as(U.ownerB, 'aal2', `select public.list_debtors($1)`, [gA])))?.includes('FORBIDDEN'), 'B no ve los morosos de A');

// Auditoría 4 B9: en riesgo = plan al día (no en rojo) y ficha con más de N días; la de prueba se antedata (se restaura al final).
const riskRow = (await db.query(`select m.id, m.created_at::text as created_at, ms.id as membership_id, ms.start_date::text as start_date from public.gym_members m
  join public.memberships ms on ms.gym_member_id = m.id and ms.gym_id = m.gym_id
 where m.gym_id=$1 and m.status='active' and ms.status='active' and private.member_access_status(m.id) <> 'red'
   and not exists (select 1 from public.checkins k where k.gym_member_id = m.id and k.created_at > now() - interval '10 days')
   -- Con una cuota vencida list_at_risk lo manda a Morosos: elegirlo hacía fallar el caso según qué fila tocara.
   and not exists (select 1 from public.invoice_balances b where b.gym_member_id = m.id and b.status in ('open','partial') and b.due_date < current_date)
 order by m.id limit 1`, [gA])).rows[0];
const riskMember = riskRow.id;
await db.query(`update public.gym_members set created_at = now() - interval '90 days' where id=$1`, [riskMember]);
// Ronda 2: también el inicio del plan, que ahora tiene que tener más de N días.
await db.query(`update public.memberships set start_date = current_date - 90 where id=$1`, [riskRow.membership_id]);
const anyBranch = (await db.query(`select id from public.gym_branches where gym_id=$1 limit 1`, [gA])).rows[0].id;
await db.query(`insert into public.checkins (gym_id, branch_id, gym_member_id, method, access_status, created_at)
  values ($1,$2,$3,'manual','green', now() - interval '40 days')`, [gA, anyBranch, riskMember]);

const riskRows = (await as(U.recA, 'aal2', `select public.list_at_risk($1,10) r`, [gA])).rows[0].r;
const risky = riskRows.find((row) => row.gym_member_id === riskMember);
ok(!!risky && !!risky.last_checkin_at, 'el socio sin venir aparece en riesgo con su última visita');
ok((await as(U.recA, 'aal2', `select public.list_at_risk($1,60) r`, [gA])).rows[0].r.every((row) => row.gym_member_id !== riskMember), 'con 60 días ya no está en riesgo');
const atRisk10 = async (tx) => {
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U.recA, aal: 'aal2', role: 'authenticated' })]);
  await tx.query(`set local role authenticated`);
  return (await tx.query(`select public.list_at_risk($1,10) r`, [gA])).rows[0].r.some((row) => row.gym_member_id === riskMember);
};
await db.transaction(async (tx) => {
  await tx.query(`update public.gym_members set created_at = now() - interval '9 days' where id=$1`, [riskMember]);
  ok(!(await atRisk10(tx)), 'una ficha cargada hace menos de 10 días todavía no está en riesgo');
  await tx.rollback();
});
await db.transaction(async (tx) => {
  await tx.query(`insert into public.invoices
    (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date, amount, currency, plan_price_id)
    values ($1,$2,$3,97,current_date - 100,current_date - 70,current_date - 70,5000,'ARS',$4)`,
    [gA, riskMember, riskRow.membership_id, anyPrice]);
  ok(!(await atRisk10(tx)), 'un moroso (semáforo en rojo) no se repite en riesgo');
  await tx.rollback();
});
// Ronda 2: quien vuelve con un plan que arrancó hoy todavía no pudo dejar de venir, aunque la ficha sea vieja.
await db.transaction(async (tx) => {
  await tx.query(`update public.memberships set start_date = private.gym_today($2) where id=$1`, [riskRow.membership_id, gA]);
  ok(!(await atRisk10(tx)), 'quien vuelve con un plan nuevo no aparece como abandono');
  await tx.rollback();
});
// Ronda 2: una cuota vencida hace 3 días con 5 de gracia deja el semáforo en amarillo, pero ya está en Morosos.
await db.transaction(async (tx) => {
  await tx.query(`update public.gym_settings set grace_days=5 where gym_id=$1`, [gA]);
  await tx.query(`insert into public.invoices
    (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date, amount, currency, plan_price_id)
    values ($1,$2,$3,97,current_date - 33,current_date - 3,current_date - 3,5000,'ARS',$4)`,
    [gA, riskMember, riskRow.membership_id, anyPrice]);
  const light = (await tx.query(`select private.member_access_status($1) s`, [riskMember])).rows[0].s;
  ok(light !== 'red' && !(await atRisk10(tx)), `un moroso dentro de la gracia (${light}) no se repite en riesgo`);
  await tx.rollback();
});
const riskSetting = (await db.query(`select inactivity_alert_days d from public.gym_settings where gym_id=$1`, [gA])).rows[0].d;
const riskDefault = (await as(U.recA, 'aal2', `select public.list_at_risk($1) r`, [gA])).rows[0].r;
const riskExplicit = (await as(U.recA, 'aal2', `select public.list_at_risk($1,$2) r`, [gA, riskSetting])).rows[0].r;
ok(JSON.stringify(riskDefault) === JSON.stringify(riskExplicit), 'sin p_days usa el ajuste del gimnasio');
ok((await err(() => as(U.recA, 'aal2', `select public.list_at_risk($1,0)`, [gA])))?.includes('INVALID_INPUT'), 'los días de riesgo tienen rango');
await db.query(`update public.gym_members set created_at = $2 where id=$1`, [riskMember, riskRow.created_at]);
await db.query(`update public.memberships set start_date = $2 where id=$1`, [riskRow.membership_id, riskRow.start_date]);

// T38 · Reportes y exportaciones (datos fijos en marzo de 2000)
await db.query(`insert into public.payments
  (gym_id, gym_member_id, amount, currency, method, paid_at, registered_by, idempotency_key)
  values ($1,$2,1000,'ARS','cash','2000-03-10 15:00+00',$3,gen_random_uuid()),
         ($1,$2,500,'ARS','transfer','2000-03-15 15:00+00',$3,gen_random_uuid())`,
  [gA, owedMember.id, U.ownerA]);
await db.query(`insert into public.invoices
  (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date, amount, currency, plan_price_id)
  values ($1,$2,$3,98,'2000-03-05','2000-04-05','2000-04-05',700,'ARS',$4)`,
  [gA, owedMember.id, owedMember.membership_id, anyPrice]);

const report = (await as(U.ownerA, 'aal2', `select public.report_summary($1,'2000-03-01','2000-03-31') r`, [gA])).rows[0].r;
ok(report.collected === '1500.00', 'el reporte suma lo cobrado en el rango');
ok(report.collected_by_method.cash === '1000.00' && report.collected_by_method.transfer === '500.00', 'lo cobrado se abre por medio de pago');
ok(report.invoiced === '700.00', 'el reporte suma lo emitido en el rango');
ok(report.checkins === 0 && report.new_members === 0 && report.ended_memberships === 0, 'un rango sin movimientos da cero');
const emptyReport = (await as(U.ownerB, 'aal2', `select public.report_summary($1,'2000-03-01','2000-03-31') r`, [gB])).rows[0].r;
ok(emptyReport.collected === '0.00' && emptyReport.invoiced === '0.00', 'un gimnasio sin datos reporta cero');
const pendingSql = (await db.query(`select coalesce(sum(balance),0)::numeric(12,2)::text s from public.invoice_balances where gym_id=$1 and status in ('open','partial')`, [gA])).rows[0].s;
const overdueSql = (await db.query(`select coalesce(sum(balance),0)::numeric(12,2)::text s from public.invoice_balances where gym_id=$1 and status in ('open','partial') and due_date < private.gym_today($1)`, [gA])).rows[0].s;
const activeSql = (await db.query(`select private.gym_active_member_count($1)::text n`, [gA])).rows[0].n;
ok(report.pending_total === pendingSql, 'pendiente = suma de saldos abiertos');
ok(report.overdue_total === overdueSql, 'vencido = suma de saldos vencidos');
// Auditoría 3 #14: la deuda de una ficha archivada no suma en Reportes, igual que en Morosos (se deshace al final).
await db.transaction(async (tx) => {
  await tx.query(`update public.gym_members set status='archived' where id=$1`, [owedMember.id]);
  // Auditoría 4 B24: el resumen semanal cuenta morosos igual que Morosos (se borra el de esta semana para que se vuelva a armar).
  await tx.query(`delete from public.notification_deliveries where template='owner_weekly_summary.v1' and gym_id=$1`, [gA]);
  await tx.query(`select private.job_weekly_owner_summary()`);
  const weekly = (await tx.query(`select payload ->> 'members_overdue' n from public.notification_deliveries where template='owner_weekly_summary.v1' and gym_id=$1`, [gA])).rows[0]?.n;
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U.ownerA, aal: 'aal2', role: 'authenticated' })]);
  await tx.query(`set local role authenticated`);
  const r = (await tx.query(`select public.report_summary($1,'2000-03-01','2000-03-31') ->> 'overdue_total' r`, [gA])).rows[0].r;
  const d = (await tx.query(`select public.list_debtors($1) ->> 'overdue_total' r`, [gA])).rows[0].r;
  ok(r === d && r !== report.overdue_total, `con el moroso archivado, el vencido de Reportes es el de Morosos: ${r} / ${d}`);
  const dn = (await tx.query(`select public.list_debtors($1) ->> 'members' n`, [gA])).rows[0].n;
  ok(weekly === dn && Number(dn) + 1 === debt.members, `el resumen semanal cuenta los mismos morosos que Morosos: ${weekly} / ${dn}`);
  await tx.rollback();
});
ok(String(report.active_members) === activeSql, 'socios activos = los que tienen membresía activa');
ok((await err(() => as(U.ownerA, 'aal2', `select public.report_summary($1,'2000-01-01','2002-12-31')`, [gA])))?.includes('INVALID_INPUT'), 'el rango del reporte tiene tope');
ok((await err(() => as(U.recA, 'aal2', `select public.report_summary($1,'2000-03-01','2000-03-31')`, [gA])))?.includes('FORBIDDEN'), 'la recepción no ve reportes');

const membersExport = (await as(U.ownerA, 'aal2', `select public.export_members($1) r`, [gA])).rows[0].r;
ok(membersExport.length >= 1 && membersExport.every((row) => 'phone_encrypted' in row), 'el export de socios trae contactos cifrados');
ok((await db.query(`select count(*)::int n from public.audit_logs where action='export.members'`)).rows[0].n === 1, 'la exportación de socios queda auditada');
ok((await err(() => as(U.recA, 'aal2', `select public.export_members($1)`, [gA])))?.includes('FORBIDDEN'), 'la recepción no exporta');

const paymentsExport = (await as(U.ownerA, 'aal2', `select public.export_payments($1,'2000-03-01','2000-03-31') r`, [gA])).rows[0].r;
ok(paymentsExport.length === 2 && paymentsExport[0].amount === '1000.00', 'el export de pagos trae los del rango');
ok((await db.query(`select count(*)::int n from public.audit_logs where action='export.payments'`)).rows[0].n === 1, 'la exportación de pagos queda auditada');

// P1: el tope es del plan, por gimnasio y por día, y suma socios y pagos. A está en Max (sin tope): se pasa a Estándar (10).
await db.query(`update public.gym_saas_subscriptions set plan_code='estandar' where gym_id=$1`, [gA]);
for (let i = 0; i < 8; i++) await as(U.ownerA, 'aal2', `select public.export_members($1)`, [gA]);
ok((await err(() => as(U.ownerA, 'aal2', `select public.export_members($1)`, [gA])))?.includes('EXPORT_LIMIT_REACHED'), 'el export tiene tope diario del plan');
await db.query(`update public.gym_saas_subscriptions set plan_code='max' where gym_id=$1`, [gA]);

// T39 · Avisos: una cuota por vencer avisa una sola vez y sin datos personales
let soonMembership = (await db.query(`select ms.id from public.memberships ms
  where ms.gym_id=$1 and ms.gym_member_id=$2 and ms.status='active' limit 1`, [gA, m1id])).rows[0];
if (!soonMembership) {
  const planForJuan = (await db.query(`select id from public.gym_plans where gym_id=$1 and active order by created_at limit 1`, [gA])).rows[0].id;
  soonMembership = {
    id: (await as(U.ownerA, 'aal2', `select public.create_membership($1,$2,$3,current_date) as id`, [gA, m1id, planForJuan])).rows[0].id,
  };
}
const soonInvoice = (await db.query(`insert into public.invoices
  (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date, amount, currency, plan_price_id)
  values ($1,$2,$3,97,(now() at time zone 'America/Argentina/Buenos_Aires')::date,
          (now() at time zone 'America/Argentina/Buenos_Aires')::date + 30,
          (now() at time zone 'America/Argentina/Buenos_Aires')::date
            + (select due_soon_days from public.gym_settings where gym_id=$1),1000,'ARS',$4)
  returning id`, [gA, m1id, soonMembership.id, anyPrice])).rows[0].id;
await db.query(`select private.job_due_reminders()`);
await db.query(`select private.job_due_reminders()`);
ok((await db.query(`select count(*)::int n from public.notifications where dedupe_key=$1`, [`due_soon:${soonInvoice}`])).rows[0].n === 1, 'un aviso en la app, aunque el job corra dos veces');
const soonChannels = (await db.query(`select channel, count(*)::int n from public.notification_deliveries where dedupe_key like $1 group by channel`, [`due_soon:${soonInvoice}:%`])).rows;
ok(soonChannels.length === 2 && soonChannels.every((row) => row.n === 1), 'un email y un push, sin duplicados');
// P3-15: si el job no corrió el día siguiente al vencimiento, el aviso de atraso sale igual (una vez).
const lateInvoice = (await db.query(`insert into public.invoices
  (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date, amount, currency, plan_price_id)
  values ($1,$2,$3,98,(now() at time zone 'America/Argentina/Buenos_Aires')::date - 30,
          (now() at time zone 'America/Argentina/Buenos_Aires')::date,
          (now() at time zone 'America/Argentina/Buenos_Aires')::date - 2,1000,'ARS',$4)
  returning id`, [gA, m1id, soonMembership.id, anyPrice])).rows[0].id;
await db.query(`select private.job_due_reminders()`);
await db.query(`select private.job_due_reminders()`);
ok((await db.query(`select count(*)::int n from public.notifications where dedupe_key=$1`, [`overdue:${lateInvoice}`])).rows[0].n === 1, 'un atraso de 2 días avisa aunque se haya salteado un día, sin repetir');
ok((await db.query(`select count(*)::int n from public.notification_deliveries where payload ?| array['phone','email','phone_hint','medical','health']`)).rows[0].n === 0, 'los avisos no llevan teléfonos ni datos de salud');
// Auditoría 4: con un plan por día vence una cuota y otra está por vencer todos los días: un solo aviso por socio y por corrida.
await db.transaction(async (tx) => {
  const daily = (await tx.query(`insert into public.gym_plans (gym_id, name, period_unit, period_count) values ($1,'Pase diario','day',1) returning id`, [gA])).rows[0].id;
  await tx.query(`insert into public.gym_plan_prices (gym_id, plan_id, amount, valid_from) values ($1,$2,1000,current_date - 30)`, [gA, daily]);
  const dm = (await tx.query(`insert into public.gym_members (gym_id, display_name, source, status, email_encrypted, email_hmac, email_hint)
    values ($1,'Diario','manual','active','v1:k:n:c:t',$2,'d@x') returning id`, [gA, H('d')])).rows[0].id;
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U.ownerA, aal: 'aal2', role: 'authenticated' })]);
  await tx.query(`set local role authenticated`);
  await tx.query(`select public.create_membership($1,$2,$3,current_date - 2)`, [gA, dm, daily]);
  await tx.query(`reset role`);
  const open = (await tx.query(`select count(*)::int n from public.invoice_balances where gym_member_id=$1 and status='open'`, [dm])).rows[0].n;
  const sentCount = async () => {
    await tx.query(`select private.job_due_reminders()`);
    return (await tx.query(`select count(distinct dedupe_key)::int n from public.notification_deliveries where gym_member_id=$1`, [dm])).rows[0].n;
  };
  const sent = await sentCount();
  // Ronda 2: la corrida siguiente avisa otra cuota en vez de elegir la ya avisada y no mandar nada.
  const sentAgain = await sentCount();
  ok(open >= 3 && sent === 1 && sentAgain === 2, `plan por día con ${open} cuotas abiertas: un solo aviso por corrida (${sent}, ${sentAgain})`);
  // Ronda 2: con due_soon_days = 1, una cuota vencida ya avisada no tapa el único día del «por vencer» de otra.
  await tx.query(`update public.gym_settings set due_soon_days=1 where gym_id=$1`, [gA]);
  const ms = (await tx.query(`select id from public.memberships where gym_member_id=$1 limit 1`, [dm])).rows[0].id;
  const soonB = (await tx.query(`insert into public.invoices
    (gym_id, gym_member_id, membership_id, period_index, period_start, period_end, due_date, amount, currency, plan_price_id)
    values ($1,$2,$3,90,(now() at time zone 'America/Argentina/Buenos_Aires')::date + 1,
            (now() at time zone 'America/Argentina/Buenos_Aires')::date + 31,
            (now() at time zone 'America/Argentina/Buenos_Aires')::date + 1,1000,'ARS',$4)
    returning id`, [gA, dm, ms, anyPrice])).rows[0].id;
  for (let i = 0; i < 3; i++) await tx.query(`select private.job_due_reminders()`);
  ok((await tx.query(`select count(*)::int n from public.notification_deliveries where dedupe_key=$1`, [`due_soon:${soonB}:email`])).rows[0].n === 1, 'una cuota vencida ya avisada no tapa el «por vencer» de otra');
  // Auditoría 4: a una ficha archivada no le llegan recordatorios ni se le suman recargos; al reactivarla, sí.
  await tx.query(`update public.gym_settings set late_fee_type='fixed', late_fee_value=1000, late_fee_after_days=0 where gym_id=$1`, [gA]);
  await tx.query(`alter table public.invoices disable trigger invoices_guard`);
  await tx.query(`update public.invoices set created_at = now() - interval '30 days' where gym_member_id=$1`, [dm]);
  await tx.query(`alter table public.invoices enable trigger invoices_guard`);
  await tx.query(`delete from public.notification_deliveries where gym_member_id=$1`, [dm]);
  await tx.query(`update public.memberships set status='ended', ended_at=now() where gym_member_id=$1`, [dm]);
  await tx.query(`update public.gym_members set status='archived' where id=$1`, [dm]);
  const tally = async () => {
    await tx.query(`select private.job_due_reminders()`);
    await tx.query(`select private.job_apply_late_fees()`);
    return (await tx.query(`select (select count(*)::int from public.notification_deliveries where gym_member_id=$1) avisos,
      (select count(*)::int from public.invoice_adjustments a join public.invoices i on i.id=a.invoice_id where i.gym_member_id=$1 and a.kind='late_fee') recargos`, [dm])).rows[0];
  };
  const gone = await tally();
  await tx.query(`update public.gym_members set status='active' where id=$1`, [dm]);
  const back = await tally();
  ok(gone.avisos === 0 && gone.recargos === 0 && back.avisos === 1 && back.recargos >= 1, `ficha archivada sin avisos ni recargos: ${JSON.stringify({ gone, back })}`);
  await tx.rollback();
});

// T40 · Plan GymBrOS: banner y bloqueos usan el mismo estado que la RPC
const planIdA = (await db.query(`select id from public.gym_plans where gym_id=$1 and active limit 1`, [gA])).rows[0].id;
const accessA = (await as(U.recA, 'aal2', `select public.my_gym_access($1) a`, [gA])).rows[0].a;
const activeNow = (await db.query(`select private.gym_active_member_count($1)::int n`, [gA])).rows[0].n;
ok(accessA.writable === true && accessA.status === 'active', 'un gimnasio al día es editable');
ok(accessA.active_members === activeNow, 'el uso del plan coincide con los socios activos');
ok((await as(invited, 'aal2', `select public.my_gym_access($1) a`, [gA])).rows[0].a.writable === true, 'el entrenador ve el estado del gimnasio');
ok((await err(() => as(U.ownerB, 'aal2', `select public.my_gym_access($1)`, [gA])))?.includes('FORBIDDEN'), 'B no ve el estado de A');

await db.query(`update public.gyms set status='suspended' where id=$1`, [gA]);
ok((await as(U.recA, 'aal2', `select public.my_gym_access($1) a`, [gA])).rows[0].a.writable === false, 'un gimnasio suspendido no es editable');
ok((await err(() => as(U.ownerA, 'aal2', `select public.create_membership($1,$2,$3,current_date)`, [gA, m1id, planIdA])))?.includes('GYM_NOT_WRITABLE'), 'suspendido no permite dar de alta');
await db.query(`update public.gyms set status='active' where id=$1`, [gA]);

const subStatus = (await db.query(`select status from public.gym_saas_subscriptions where gym_id=$1`, [gA])).rows[0].status;
await db.query(`update public.gym_saas_subscriptions set status='suspended' where gym_id=$1`, [gA]);
ok((await as(U.ownerA, 'aal2', `select public.my_gym_access($1) a`, [gA])).rows[0].a.writable === false, 'una suscripción suspendida bloquea el panel');
await db.query(`update public.gym_saas_subscriptions set status=$2 where gym_id=$1`, [gA, subStatus]);
ok((await as(U.ownerA, 'aal2', `select public.my_gym_access($1) a`, [gA])).rows[0].a.writable === true, 'al regularizarla vuelve a habilitarse');

// T41 · Acciones sobre un gimnasio (plan, prueba, precio y estado)
const finUser = '00000000-0000-0000-0000-0000000000f1';
const sopUser = '00000000-0000-0000-0000-0000000000f2';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'fin@x.com',now()),($2,'sop@x.com',now())`, [finUser, sopUser]);
await db.query(`insert into public.platform_staff(user_id,role) values ($1,'finance'),($2,'support')`, [finUser, sopUser]);

const planBefore = (await db.query(`select plan_code from public.gym_saas_subscriptions where gym_id=$1`, [gA])).rows[0].plan_code;
const planChange = (await as(finUser, 'aal2', `select public.admin_change_gym_plan($1,'plus','${ENC("subió de plan el piloto")}') r`, [gA])).rows[0].r;
ok(planChange.plan_code === 'plus' && planChange.over_limit === false, 'finanzas cambia el plan y avisa si se pasa del límite');
ok((await err(() => as(sopUser, 'aal2', `select public.admin_change_gym_plan($1,'free','${ENC("motivo suficientemente largo")}')`, [gA])))?.includes('FORBIDDEN'), 'soporte no cambia planes');
ok((await err(() => as(finUser, 'aal2', `select public.admin_change_gym_plan($1,'plus','abc')`, [gA])))?.includes('INVALID_INPUT'), 'el cambio de plan pide motivo (cifrado)');
ok((await err(() => as(finUser, 'aal2', `select public.admin_change_gym_plan($1,'no-existe','${ENC("motivo suficientemente largo")}')`, [gA])))?.includes('NOT_FOUND'), 'rechaza un plan inexistente');

ok((await err(() => as(sopUser, 'aal2', `select public.admin_extend_trial($1, current_date + 15, '${ENC("extiende la prueba")}')`, [gA])))?.includes('NOT_IN_TRIAL'), 'solo se extiende una prueba en curso');
await db.query(`update public.gym_saas_subscriptions set status='trialing' where gym_id=$1`, [gA]);
await as(sopUser, 'aal2', `select public.admin_extend_trial($1, current_date + 15, '${ENC("extiende la prueba")}')`, [gA]);
ok((await db.query(`select trial_ends_on from public.gym_saas_subscriptions where gym_id=$1`, [gA])).rows[0].trial_ends_on !== null, 'soporte extiende la prueba');
ok((await err(() => as(sopUser, 'aal2', `select public.admin_extend_trial($1, current_date - 1, '${ENC("fecha vieja")}')`, [gA])))?.includes('INVALID_INPUT'), 'la prueba no vence en el pasado');

ok((await err(() => as(sopUser, 'aal2', `select public.admin_set_price_override($1, 1000, '${ENC("precio especial del piloto")}')`, [gA])))?.includes('FORBIDDEN'), 'soporte no fija precios');
await as(finUser, 'aal2', `select public.admin_set_price_override($1, 30000, '${ENC("precio especial del piloto")}')`, [gA]);
ok((await db.query(`select price_override from public.gym_saas_subscriptions where gym_id=$1`, [gA])).rows[0].price_override === '30000.00', 'finanzas fija un precio especial');
ok((await err(() => as(finUser, 'aal2', `select public.admin_set_price_override($1, -5, '${ENC("precio negativo no vale")}')`, [gA])))?.includes('INVALID_INPUT'), 'el precio especial no es negativo');
// Auditoría 4, B13: el precio especial es del plan para el que se negoció. Con el mismo plan queda; con otro, se borra.
const samePlan = (await as(finUser, 'aal2', `select public.admin_change_gym_plan($1,'plus','${ENC("termina la prueba en su plan")}') r`, [gA])).rows[0].r;
ok(samePlan.price_override_cleared === false && (await db.query(`select price_override from public.gym_saas_subscriptions where gym_id=$1`, [gA])).rows[0].price_override === '30000.00',
  'confirmar el mismo plan desde la Admin no toca el precio especial');
const otherPlan = (await as(finUser, 'aal2', `select public.admin_change_gym_plan($1,'estandar','${ENC("baja de plan acordada")}') r`, [gA])).rows[0].r;
ok(otherPlan.price_override_cleared === true && (await db.query(`select price_override from public.gym_saas_subscriptions where gym_id=$1`, [gA])).rows[0].price_override === null,
  'cambiar el plan desde la Admin borra el precio especial del plan anterior y lo avisa');
ok((await db.query(`select metadata from public.audit_logs where action='admin.gym_plan' and gym_id=$1 order by id desc limit 1`, [gA])).rows[0].metadata.price_override_cleared === 30000,
  'el precio especial que se borró queda en la auditoría');
await as(finUser, 'aal2', `select public.admin_set_price_override($1, null, '${ENC("vuelve al precio de lista")}')`, [gA]);

ok((await db.query(`select count(*)::int n from public.audit_logs where action='admin.gym_plan' and actor_kind='platform'`)).rows[0].n >= 1, 'las acciones de la Admin se auditan como plataforma');
await db.query(`update public.gym_saas_subscriptions set plan_code=$2, price_override=null, trial_ends_on=null, status='active' where gym_id=$1`, [gA, planBefore]);

// T42 · Facturación SaaS
const detailWithInvoices = (await as(U.admin, 'aal2', `select public.admin_gym_detail($1) d`, [gA])).rows[0].d;
ok(Array.isArray(detailWithInvoices.invoices), 'la ficha del gimnasio trae facturas (sin columna status inexistente)');

const issued = (await as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2001-01-01','2001-01-31','2001-02-10',45000) r`, [gA])).rows[0].r;
const invoiceId = issued.invoice_id;
ok(!!invoiceId, 'emite una factura SaaS');
ok((await err(() => as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2001-01-01','2001-01-31','2001-02-10',45000)`, [gA])))?.includes('ALREADY_EXISTS'), 'no duplica la factura del mismo período');
ok((await err(() => as(sopUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2001-03-01','2001-03-31','2001-04-10',1)`, [gA])))?.includes('FORBIDDEN'), 'soporte no emite facturas');
// Auditoría 4 (menor): un año mal escrito en el vencimiento no entra (31 días antes o 60 después del período, ronda 2).
ok((await err(() => as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2001-03-01','2001-03-31','2011-04-10',1)`, [gA])))?.includes('INVALID_INPUT')
  && (await err(() => as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2001-03-01','2001-03-31','1991-04-10',1)`, [gA])))?.includes('INVALID_INPUT'),
  'el vencimiento tiene que estar a un año del período como mucho');
ok((await err(() => as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2026-12-01','2026-12-31','2025-12-10',1)`, [gA])))?.includes('INVALID_INPUT')
  && (await err(() => as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2026-12-01','2026-12-31','2027-12-10',1)`, [gA])))?.includes('INVALID_INPUT'),
  'ni con el año corrido en uno, para atrás o para adelante');

const payKey = '99999999-9999-4999-8999-999999999999';
const payOne = (await as(finUser, 'aal2', `select public.admin_register_saas_payment($1,20000,'transfer',now(),null,$2) r`, [invoiceId, payKey])).rows[0].r;
const payTwo = (await as(finUser, 'aal2', `select public.admin_register_saas_payment($1,20000,'transfer',now(),null,$2) r`, [invoiceId, payKey])).rows[0].r;
ok(payOne.duplicate === false && payTwo.duplicate === true, 'el pago SaaS es idempotente');
ok((await db.query(`select count(*)::int n from public.saas_payments where saas_invoice_id=$1`, [invoiceId])).rows[0].n === 1, 'queda un solo pago registrado');
const halfInvoice = (await db.query(`select status, balance from public.saas_invoice_balances where invoice_id=$1`, [invoiceId])).rows[0];
ok(halfInvoice.status === 'partial' && halfInvoice.balance === '25000.00', 'la factura queda parcial');
// Auditoría 4, B8: el panel del dueño muestra ese estado leyendo la vista con su sesión; otro gimnasio no la ve.
const ownerSees = (u) => as(u, 'aal2', `select status from public.saas_invoice_balances where invoice_id=$1`, [invoiceId]);
ok((await ownerSees(U.ownerA)).rows[0]?.status === 'partial' && (await ownerSees(U.ownerB)).rows.length === 0 && (await ownerSees(U.recA)).rows.length === 0,
  'el dueño ve el estado de su factura de GymBrOS; recepción y otro gimnasio no');

await as(finUser, 'aal2', `select public.admin_set_arca_cae($1,'12345678901234')`, [invoiceId]);
ok((await db.query(`select arca_cae from public.saas_invoices where id=$1`, [invoiceId])).rows[0].arca_cae === '12345678901234', 'guarda el CAE');
ok((await err(() => as(finUser, 'aal2', `select public.admin_set_arca_cae($1,'123')`, [invoiceId])))?.includes('INVALID_INPUT'), 'el CAE son 14 dígitos');

const overdueInvoice = (await as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2001-02-01','2001-02-28','2001-03-10',10000) r`, [gA])).rows[0].r.invoice_id;
const overdueList = (await as(U.admin, 'aal2', `select public.admin_list_saas_invoices(null, true) r`)).rows[0].r;
ok(overdueList.some((row) => row.invoice_id === overdueInvoice), 'la lista marca las facturas vencidas');
// Auditoría 4, B16: nada pone la suscripción en past_due; la lista de gimnasios lo calcula con las facturas vencidas.
const boardStatus = async (g) => (await as(U.admin, 'aal2', `select saas_status from public.admin_list_gyms() where gym_id=$1`, [g])).rows[0].saas_status;
ok((await boardStatus(gA)) === 'past_due' && (await db.query(`select status from public.gym_saas_subscriptions where gym_id=$1`, [gA])).rows[0].status === 'active',
  'con una factura vencida el tablero dice "con deuda" aunque la suscripción siga active');
ok((await boardStatus(gB)) === (await db.query(`select status from public.gym_saas_subscriptions where gym_id=$1`, [gB])).rows[0].status,
  'sin facturas vencidas, el tablero muestra el estado de la suscripción');
const partialList = (await as(U.admin, 'aal2', `select public.admin_list_saas_invoices('partial', null) r`)).rows[0].r;
ok(partialList.some((row) => row.invoice_id === invoiceId), 'la lista filtra por estado');

// Auditoría 4, B14: una factura con pagos no se anula (los pagos no se borran); una sin pagos, sí.
ok((await err(() => as(finUser, 'aal2', `select public.admin_void_saas_invoice($1,'${ENC("factura de prueba mal emitida")}')`, [invoiceId])))?.includes('INVOICE_HAS_PAYMENTS'), 'una factura con pagos no se anula');
ok((await db.query(`select status from public.saas_invoice_balances where invoice_id=$1`, [invoiceId])).rows[0].status === 'partial', 'y sigue vigente con su pago');
const unpaidInvoice = (await as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2001-04-01','2001-04-30','2001-05-10',5000) r`, [gA])).rows[0].r.invoice_id;
await as(finUser, 'aal2', `select public.admin_void_saas_invoice($1,'${ENC("factura de prueba mal emitida")}')`, [unpaidInvoice]);
ok((await db.query(`select voided_at is not null v from public.saas_invoices where id=$1`, [unpaidInvoice])).rows[0].v === true, 'anula la factura sin pagos');
ok((await err(() => as(finUser, 'aal2', `select public.admin_void_saas_invoice($1,'${ENC("otra vez el mismo motivo")}')`, [unpaidInvoice])))?.includes('ALREADY_VOIDED'), 'no anula dos veces');
ok((await db.query(`select status from public.saas_invoice_balances where invoice_id=$1`, [unpaidInvoice])).rows[0].status === 'void', 'la vista marca la factura anulada');
// Las facturas anuladas con pagos de antes de este arreglo siguen existiendo: los tramos de abajo usan una.
await db.query(`update public.saas_invoices set voided_at = now(), void_reason = 'anulada con pagos antes de 20261209040004' where id=$1`, [invoiceId]);
ok((await db.query(`select count(*)::int n from public.audit_logs where action in ('admin.saas_invoice','admin.saas_payment','admin.saas_cae','admin.saas_invoice_void')`)).rows[0].n >= 4, 'la facturación queda auditada');

// T43 · Planes SaaS: límites y funciones
const planPriceBefore = (await db.query(`select monthly_price from public.saas_plans where code='estandar'`)).rows[0].monthly_price;
await as(U.admin, 'aal2', `select public.admin_update_saas_plan('estandar', 120, 6, 2, 25, 55000, 'ajuste del dueño de producto')`);
const tunedPlan = (await db.query(`select max_active_members, max_staff, max_csv_exports_per_day, monthly_price from public.saas_plans where code='estandar'`)).rows[0];
ok(tunedPlan.max_active_members === 120 && tunedPlan.max_staff === 6 && tunedPlan.max_csv_exports_per_day === 25 && tunedPlan.monthly_price === '55000.00', 'actualiza límites y precio del plan');
// Vuelve a la matriz de P1 (equipo 5, una sede, 10 exportaciones): los tramos que siguen la usan.
await as(U.admin, 'aal2', `select public.admin_update_saas_plan('estandar', 100, 5, 1, 10, $1, 'vuelve a los valores del piloto')`, [planPriceBefore]);
ok((await err(() => as(finUser, 'aal2', `select public.admin_update_saas_plan('estandar', 1, 1, 1, 1, 1, 'no es superadmin')`)))?.includes('FORBIDDEN'), 'finanzas no edita planes');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_update_saas_plan('estandar', 0, null, null, null, 1000, 'limite invalido')`)))?.includes('INVALID_INPUT'), 'los límites son positivos');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_update_saas_plan('estandar', 100, 5, 1, 0, 1000, 'cero exportaciones')`)))?.includes('INVALID_INPUT'), 'el tope de exportaciones es positivo o vacío');

// Auditoría 4, B12: la factura sin monto no cruza un cambio de precio (de lista o especial). Estándar cambió de precio recién.
const psOwner = '00000000-0000-0000-0000-00000000a4b1';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'precio@x.com',now())`, [psOwner]);
await as(psOwner, 'aal1', `select public.upsert_my_profile('Nombre', true, 't1', 'p1')`);
const psGym = (await as(psOwner, 'aal2', `select public.create_gym('Gym Precio','gym-precio','Central') id`)).rows[0].id;
const psSince = (days) => db.query(`update public.gym_saas_subscriptions set plan_code='estandar', current_period_start = current_date - $2::int where gym_id=$1`, [psGym, days]);
const psIssue = (from, to) => as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1, current_date + $2::int, current_date + $3::int, current_date + $3::int + 10) r`, [psGym, from, to]);
const psAmount = async (res) => (await db.query(`select amount from public.saas_invoices where id=$1`, [res.rows[0].r.invoice_id])).rows[0].amount;
await psSince(60);
ok((await db.query(`select price_since = current_date x from public.saas_plans where code='estandar'`)).rows[0].x === true, 'cambiar el precio de lista anota que rige desde hoy');
ok((await err(() => psIssue(-30, -1)))?.includes('PLAN_CHANGED_IN_PERIOD'), 'el mes que ya corría no sale solo con el precio de lista nuevo');
ok((await psAmount(await psIssue(0, 30))) === planPriceBefore, 'el período que empieza hoy sale solo con el precio nuevo');
await db.query(`update public.saas_plans set price_since = current_date - 90 where code='estandar'`);
await as(U.admin, 'aal2', `select public.admin_update_saas_plan('estandar', 100, 5, 1, 10, $1, 'mismo precio, sin cambio')`, [planPriceBefore]);
ok((await db.query(`select price_since = current_date - 90 x from public.saas_plans where code='estandar'`)).rows[0].x === true, 'guardar el plan con el mismo precio no mueve la fecha');
ok((await psAmount(await psIssue(-30, -1))) === planPriceBefore, 'con el precio vigente desde antes, el mes pasado sale solo');
await as(finUser, 'aal2', `select public.admin_set_price_override($1, 40000, '${ENC("precio especial acordado")}')`, [psGym]);
ok((await err(() => psIssue(-59, -31)))?.includes('PLAN_CHANGED_IN_PERIOD'), 'un período anterior al precio especial no sale solo con ese precio');
await psSince(60);
await as(finUser, 'aal2', `select public.admin_set_price_override($1, 40000, '${ENC("el mismo precio especial")}')`, [psGym]);
ok((await db.query(`select current_period_start = current_date - 60 x from public.gym_saas_subscriptions where gym_id=$1`, [psGym])).rows[0].x === true, 'guardar el mismo precio especial no arranca el período');
await db.query(`update public.saas_plans set price_since = current_date where code='estandar'`);
ok((await psAmount(await psIssue(-59, -31))) === '40000.00', 'con precio especial vigente, el cambio del precio de lista no frena la factura');

// Plus tiene CSV desde P1: se apaga y se vuelve a prender (Free ya no lo tiene).
await as(U.admin, 'aal2', `select public.admin_set_plan_feature('plus','csv_export',false,'el plan plus no exporta')`);
ok((await db.query(`select enabled from public.saas_plan_features where plan_code='plus' and feature='csv_export'`)).rows[0].enabled === false, 'apaga una función del plan');
await as(U.admin, 'aal2', `select public.admin_set_plan_feature('plus','csv_export',true,'vuelve a habilitarla')`);
ok((await db.query(`select enabled from public.saas_plan_features where plan_code='plus' and feature='csv_export'`)).rows[0].enabled === true, 'vuelve a prenderla');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_set_plan_feature('free','inventada',true,'funcion desconocida')`)))?.includes('INVALID_INPUT'), 'rechaza funciones desconocidas');
ok((await db.query(`select count(*)::int n from public.audit_logs where action in ('admin.saas_plan','admin.saas_feature')`)).rows[0].n >= 4, 'los cambios de planes quedan auditados');

// T44 · Usuarios: búsqueda exacta y notas cifradas
const foundByEmail = (await as(U.admin, 'aal2', `select public.admin_search_user('athlete@x.com', null) u`)).rows[0].u;
ok(foundByEmail.user_id === U.athlete && foundByEmail.email_masked === 'a•••@x.com', 'busca por email y lo enmascara');
ok(foundByEmail.phone_hint === '5678', 'la búsqueda devuelve solo los últimos 4 del teléfono');
const foundByPhone = (await as(U.admin, 'aal2', `select public.admin_search_user(null, $1) u`, [H('d')])).rows[0].u;
ok(foundByPhone.user_id === U.athlete, 'busca por índice ciego del teléfono');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_search_user(null, null)`)))?.includes('INVALID_INPUT'), 'pide email o teléfono');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_search_user('nadie@x.com', null)`)))?.includes('NOT_FOUND'), 'sin resultados avisa');
ok((await err(() => as(finUser, 'aal2', `select public.admin_search_user('athlete@x.com', null)`)))?.includes('FORBIDDEN'), 'finanzas no busca usuarios');

const noteId = (await as(sopUser, 'aal2', `select public.admin_add_support_note(null, $1, 'v1:nota-de-prueba') n`, [U.athlete])).rows[0].n;
ok(!!noteId, 'soporte agrega una nota');
const notesList = (await as(U.admin, 'aal2', `select public.admin_list_support_notes($1, null) n`, [U.athlete])).rows[0].n;
ok(notesList.length === 1 && notesList[0].body_encrypted === 'v1:nota-de-prueba', 'lista la nota cifrada del usuario');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_list_support_notes(null, null)`)))?.includes('INVALID_INPUT'), 'la lista pide destinatario');
ok((await db.query(`select count(*)::int n from public.audit_logs where action in ('admin.user_search','admin.support_note')`)).rows[0].n >= 2, 'búsqueda y notas quedan auditadas');

// T45 · Dashboard y operación
const overview = (await as(U.admin, 'aal2', `select public.admin_overview() o`)).rows[0].o;
const mrrSql = (await db.query(`select coalesce(sum(coalesce(s.price_override, p.monthly_price)),0)::numeric(12,2)::text v
  from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code
 where s.status in ('active','past_due')`)).rows[0].v;
ok(overview.mrr === mrrSql, 'el MRR coincide con la suma de las suscripciones vigentes');
ok(Object.values(overview.gyms_by_status).reduce((a, b) => a + b, 0) >= 2, 'cuenta los gimnasios por estado');
const jobsRun = (await as(U.admin, 'aal2', `select public.admin_job_runs(10) r`)).rows[0].r;
ok(jobsRun.length >= 1 && 'job' in jobsRun[0], 'lista las últimas tareas');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_job_runs(0)`)))?.includes('INVALID_INPUT'), 'el límite de tareas tiene rango');
const deliveryStats = (await as(U.admin, 'aal2', `select public.admin_delivery_stats() s`)).rows[0].s;
ok(deliveryStats.failed === (await db.query(`select count(*)::int n from public.notification_deliveries where status='failed'`)).rows[0].n, 'las estadísticas de avisos coinciden');
ok((await err(() => as(finUser, 'aal2', `select public.admin_job_runs(10)`)))?.includes('FORBIDDEN'), 'finanzas no ve la operación');

// Ninguna función admin_* toca el dinero de los socios (AGENTS.md §2.7).
const adminFns = (await db.query(`select p.proname, p.prosrc from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public' and p.proname like 'admin!_%' escape '!'`)).rows;
// Calificado con public. como la guardia SQL: 'invoices' suelto es una clave JSON legítima de admin_gym_detail.
const memberMoney = /public\.(payments|payment_allocations|payment_voids|invoices|invoice_balances|invoice_adjustments|member_credits|gym_plan_prices)\b/i;
ok(adminFns.length >= 10 && adminFns.every((fn) => !memberMoney.test(fn.prosrc)), 'ninguna función admin_* lee el dinero de los socios');

// T50 · Acceso de emergencia
const adminTwo = '00000000-0000-0000-0000-0000000000a2';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'admin2@x.com',now())`, [adminTwo]);
await db.query(`insert into public.platform_staff(user_id,role) values ($1,'superadmin')`, [adminTwo]);
ok((await err(() => as(sopUser, 'aal2', `select public.admin_open_access_grant($1,null,'contact','necesito revisar el caso',15)`, [gA])))?.includes('FORBIDDEN'), 'soporte no abre accesos de emergencia');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_open_access_grant($1,null,'contact','corto',15)`, [gA])))?.includes('INVALID_INPUT'), 'el motivo del acceso pide 10 caracteres');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_open_access_grant($1,null,'contact','${ENC("necesito revisar el caso")}',90)`, [gA])))?.includes('INVALID_INPUT'), 'el acceso dura como mucho 60 minutos');

const grantId = (await as(U.admin, 'aal2', `select public.admin_open_access_grant($1,null,'contact','${ENC("el gimnasio no puede entrar al panel")}',30) g`, [gA])).rows[0].g;
ok(!!grantId, 'abre un acceso de emergencia');
ok((await db.query(`select count(*)::int n from public.notifications where template='support_access.v1' and user_id=$1`, [U.ownerA])).rows[0].n >= 1, 'avisa a los dueños del gimnasio');
const revealed = (await as(U.admin, 'aal2', `select public.admin_reveal_user_phone($1,$2) p`, [grantId, U.athlete])).rows[0].p;
ok(typeof revealed === 'string' && revealed.startsWith('v1:'), 'con acceso vigente devuelve el teléfono cifrado');
ok((await err(() => as(adminTwo, 'aal2', `select public.admin_close_access_grant($1)`, [grantId])))?.includes('NOT_FOUND'), 'solo el que abrió puede cerrarlo');

await as(U.admin, 'aal2', `select public.admin_close_access_grant($1)`, [grantId]);
ok((await err(() => as(U.admin, 'aal2', `select public.admin_reveal_user_phone($1,$2)`, [grantId, U.athlete])))?.includes('FORBIDDEN'), 'cerrado el acceso, no se puede ver el teléfono');

const expiredGrant = (await as(U.admin, 'aal2', `select public.admin_open_access_grant($1,null,'contact','${ENC("prueba de vencimiento")}',5) g`, [gA])).rows[0].g;
await db.query(`update public.admin_access_grants
  set starts_at = now() - interval '10 minutes', expires_at = now() - interval '1 minute' where id=$1`, [expiredGrant]);
ok((await err(() => as(U.admin, 'aal2', `select public.admin_reveal_user_phone($1,$2)`, [expiredGrant, U.athlete])))?.includes('FORBIDDEN'), 'a los 60 minutos el acceso deja de servir solo');
ok((await db.query(`select count(*)::int n from public.audit_logs where action='admin.reveal_phone' and actor_kind='platform'`)).rows[0].n === 1, 'ver un teléfono queda auditado');

// Revisión externa · arreglos 1 a 7
// 1. Los filtros "deuda" y "apto" van en SQL: cuentan sobre todos los socios, no sobre la página.
// 20261213010001: solo lo vencido, con la excepción de las cuotas posteriores a la baja (como Morosos).
const debtSql = (await db.query(`select count(*)::int n from public.gym_members m
  where m.gym_id=$1 and m.status='active' and exists (select 1 from public.invoice_balances b
    where b.gym_member_id=m.id and b.status in ('open','partial') and b.balance > 0 and b.due_date < private.gym_today($1)
      and not exists (select 1 from public.memberships ms where ms.id=b.membership_id
                        and ms.cancel_effective_date is not null and b.period_start >= ms.cancel_effective_date))`, [gA])).rows[0].n;
const debtRows = (await as(U.recA, 'aal2', `select public.search_gym_members($1,null,null,'active',100,0,'deuda') r`, [gA])).rows[0].r;
ok(debtRows.length === debtSql && debtRows.every((row) => Number(row.balance_due) > 0), 'el filtro de deuda trae a todos los que deben y solo a ellos');
const onePerPage = (await as(U.recA, 'aal2', `select public.search_gym_members($1,null,null,'active',1,1,'deuda') r`, [gA])).rows[0].r;
ok(debtSql < 2 || (onePerPage.length === 1 && Number(onePerPage[0].balance_due) > 0), 'la paginación del filtro cuenta sobre el total');
ok((await err(() => as(invited, 'aal2', `select public.search_gym_members($1,null,null,'active',30,0,'deuda')`, [gA])))?.includes('FORBIDDEN'), 'el entrenador no filtra por deuda');
const aptoRows = (await as(U.ownerA, 'aal2', `select public.search_gym_members($1,null,null,'active',100,0,'apto') r`, [gA])).rows[0].r;
const aptoSql = (await db.query(`select count(*)::int n from public.gym_members m where m.gym_id=$1 and m.status='active'
  and coalesce((select c.expires_on from public.medical_clearances c where c.gym_member_id=m.id
    order by c.created_at desc limit 1) < private.gym_today($1) + 31, true)`, [gA])).rows[0].n;
ok(aptoRows.length === aptoSql, 'el filtro de apto incluye vencidos y por vencer en 30 días');
ok((await err(() => as(U.ownerA, 'aal2', `select public.search_gym_members($1,null,null,'active',30,0,'otro')`, [gA])))?.includes('INVALID_INPUT'), 'rechaza filtros desconocidos');

// 3. El archivo del apto tiene que ser de ese gimnasio y ese socio.
const foreignApto = `${gB}/${m1id}/${'00000000-0000-4000-8000-000000000999'}.bin`;
ok((await err(() => as(U.recA, 'aal2', `select public.record_medical_clearance($1,$2,current_date,current_date + 30,$3)`, [gA, m1id, foreignApto])))?.includes('INVALID_INPUT'), 'no acepta un archivo de apto de otra carpeta');

// 4. La Admin no ve el motivo ni los datos de lo que hacen los gimnasios.
const auditRows = (await as(U.admin, 'aal2', `select public.admin_audit_search(null,$1,100,0) r`, [gA])).rows[0].r;
ok(auditRows.some((row) => row.actor_kind !== 'platform') && auditRows.filter((row) => row.actor_kind !== 'platform').every((row) => row.reason === null && row.metadata === null), 'la auditoría de la Admin oculta motivos y datos de los gimnasios');
ok(auditRows.some((row) => row.actor_kind === 'platform' && row.reason !== null), 'los motivos de la plataforma se siguen viendo');

// 5. Pedir ingreso tiene tope y no entra en un gimnasio suspendido.
const joiner4 = '00000000-0000-0000-0000-0000000000d4';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'joiner4@x.com',now())`, [joiner4]);
await as(joiner4, 'aal1', `select public.upsert_my_profile('joiner4',true,'t1','p1')`);
await db.query(`update public.gyms set status='suspended' where id=$1`, [gA]);
ok((await err(() => as(joiner4, 'aal1', `select public.request_join($1,false)`, [second])))?.includes('GYM_NOT_WRITABLE'), 'un gimnasio suspendido no recibe solicitudes');
await db.query(`update public.gyms set status='active' where id=$1`, [gA]);
let joinLimit = null;
for (let i = 0; i < 12 && !joinLimit?.includes('RATE_LIMITED'); i++) {
  joinLimit = await err(() => as(joiner4, 'aal1', `select public.request_join($1,false)`, [second]));
}
ok(joinLimit?.includes('RATE_LIMITED'), 'repetir pedidos de ingreso choca con el tope');

// 6 y 7. Facturas SaaS anuladas: ni pagos ni CAE.
ok((await err(() => as(finUser, 'aal2', `select public.admin_register_saas_payment($1,1000,'transfer',now(),null,gen_random_uuid())`, [invoiceId])))?.includes('ALREADY_VOIDED'), 'no se cobra una factura anulada');
ok((await as(finUser, 'aal2', `select public.admin_register_saas_payment($1,20000,'transfer',now(),null,$2) r`, [invoiceId, payKey])).rows[0].r.duplicate === true, 'el reintento de un pago viejo sigue siendo duplicado');
ok((await err(() => as(finUser, 'aal2', `select public.admin_set_arca_cae($1,'99999999999999')`, [invoiceId])))?.includes('ALREADY_VOIDED'), 'no se carga CAE en una factura anulada');
ok((await err(() => as(finUser, 'aal2', `select public.admin_set_arca_cae($1,'99999999999999')`, [overdueInvoice]))) === null, 'una factura vigente acepta su CAE');
ok((await err(() => as(finUser, 'aal2', `select public.admin_set_arca_cae($1,'11111111111111')`, [overdueInvoice])))?.includes('ALREADY_EXISTS'), 'el CAE no se pisa');

// T60 · Número de socio
const numbersA = (await db.query(`select member_number from public.gym_members where gym_id=$1 order by member_number`, [gA])).rows.map((row) => row.member_number);
ok(numbersA.length > 0 && numbersA.every((n, i) => n === i + 1), 'las fichas existentes quedan numeradas 1, 2, 3… por orden de alta');
const numbersB = (await db.query(`select min(member_number) n from public.gym_members where gym_id=$1`, [gB])).rows[0].n;
ok(numbersB === 1 || numbersB === null, 'cada gimnasio empieza su propia numeración');
const nextA = (await db.query(`select next_member_number n from public.gyms where id=$1`, [gA])).rows[0].n;
const createdNum = (await as(U.recA, 'aal2', `select public.create_gym_member($1,'Socio Numerado',null,null,null,'v1:mail',$2,'9@x') r`, [gA, H('7')])).rows[0].r;
ok((await db.query(`select member_number from public.gym_members where id=$1`, [createdNum.gym_member_id])).rows[0].member_number === nextA, 'el alta toma el siguiente número');
ok((await db.query(`select next_member_number n from public.gyms where id=$1`, [gA])).rows[0].n === nextA + 1, 'el contador avanza');

ok((await err(() => as(U.recA, 'aal2', `select public.set_member_number($1,$2,500,'${ENC("número del papel")}')`, [gA, createdNum.gym_member_id])))?.includes('FORBIDDEN'), 'la recepción no cambia números');
ok((await err(() => as(U.ownerA, 'aal2', `select public.set_member_number($1,$2,1,'${ENC("número del papel")}')`, [gA, createdNum.gym_member_id])))?.includes('MEMBER_NUMBER_TAKEN'), 'no repite un número en uso');
await as(U.ownerA, 'aal2', `select public.set_member_number($1,$2,500,'${ENC("número del papel")}')`, [gA, createdNum.gym_member_id]);
ok((await db.query(`select next_member_number n from public.gyms where id=$1`, [gA])).rows[0].n === 501, 'cambiar a un número alto corre el contador');
ok((await err(() => as(U.ownerB, 'aal2', `select public.set_member_number($1,$2,600,'${ENC("ajeno")}')`, [gA, createdNum.gym_member_id])))?.includes('FORBIDDEN'), 'B no toca números de A');
const byNumber = (await as(U.recA, 'aal2', `select public.search_gym_members($1,'#500',null) r`, [gA])).rows[0].r;
ok(byNumber.length === 1 && byNumber[0].member_number === 500, 'busca por número con o sin #');
ok((await as(U.recA, 'aal2', `select public.search_gym_members($1,'5',null) r`, [gA])).rows[0].r.every((row) => row.member_number === 5), 'un número de un dígito busca por número');

// Importación con números propios: se respetan y los automáticos no los pisan.
const numRows = JSON.stringify([
  { row: 1, display_name: 'Sin número', email_enc: 'v1:a', email_hmac: H('8'), email_hint: 'a@x' },
  { row: 2, display_name: 'Con 900', email_enc: 'v1:b', email_hmac: H('9'), email_hint: 'b@x', member_number: '900' },
]);
const numPreview = (await as(U.recA, 'aal2', `select public.import_members_preview($1,$2::jsonb) r`, [gA, numRows])).rows[0].r;
ok(numPreview[1].member_number === 900 && numPreview[1].errors.length === 0, 'la vista previa acepta el número de la planilla');
const dupNumPreview = (await as(U.recA, 'aal2', `select public.import_members_preview($1,$2::jsonb) r`, [gA, JSON.stringify([{ row: 1, display_name: 'X', email_hmac: H('b'), member_number: '500' }])])).rows[0].r;
ok(dupNumPreview[0].errors.includes('numero_en_uso'), 'avisa si el número ya está usado');
await as(U.recA, 'aal2', `select public.import_members_commit($1,gen_random_uuid(),$2::jsonb)`, [gA, numRows]);
ok((await db.query(`select member_number from public.gym_members where gym_id=$1 and display_name='Con 900'`, [gA])).rows[0].member_number === 900, 'la importación respeta el número');
ok((await db.query(`select member_number from public.gym_members where gym_id=$1 and display_name='Sin número'`, [gA])).rows[0].member_number === 901, 'los automáticos siguen después del más alto');
ok((await db.query(`select count(*)::int n from (select member_number from public.gym_members where gym_id=$1 group by 1 having count(*) > 1) d`, [gA])).rows[0].n === 0, 'ningún número se repite en el gimnasio');

const since = (await db.query(`select private.member_since($1) d, (select min(start_date) from public.memberships where gym_member_id=$1) m`, [m1id])).rows[0];
ok(since.d !== null && (since.m === null || since.d.getTime() === since.m.getTime()), '"socio desde" es la primera membresía');

// T61 · Foto de perfil
const avatarPath = `${joiner}/00000000-0000-4000-8000-0000000000aa.jpg`;
ok((await as(joiner, 'aal1', `select public.set_my_avatar($1) old`, [avatarPath])).rows[0].old === null, 'el socio carga su foto');
ok((await err(() => as(joiner, 'aal1', `select public.set_my_avatar($1)`, [`${U.athlete}/00000000-0000-4000-8000-0000000000ab.jpg`])))?.includes('INVALID_INPUT'), 'no puede apuntar a la carpeta de otro');
ok((await err(() => as(joiner, 'aal1', `select public.set_my_avatar('foto.png')`)))?.includes('INVALID_INPUT'), 'solo rutas de JPEG en su carpeta');
const avatarsA = (await as(U.recA, 'aal2', `select public.gym_member_avatars($1,$2::uuid[]) r`, [gA, [approved.gym_member_id]])).rows[0].r;
ok(avatarsA[approved.gym_member_id] === avatarPath, 'la recepción obtiene la ruta de la foto de su socio');
ok((await err(() => as(U.ownerB, 'aal2', `select public.gym_member_avatars($1,$2::uuid[])`, [gA, [approved.gym_member_id]])))?.includes('FORBIDDEN'), 'otro gimnasio no ve las fotos');
ok((await as(U.recA, 'aal2', `select private.can_view_avatar($1) v`, [joiner])).rows[0].v === true, 'el staff de su gimnasio puede ver la foto');
ok((await as(U.ownerB, 'aal2', `select private.can_view_avatar($1) v`, [joiner])).rows[0].v === false, 'el staff de otro gimnasio no');
ok((await as(U.stranger, 'aal1', `select private.can_view_avatar($1) v`, [joiner])).rows[0].v === false, 'un desconocido no');
// Auditoría 4: con la ficha archivada ya no es socio, y la foto es la de hoy (se pone directo: archivar da de baja el plan).
await db.query(`update public.gym_members set status='archived' where id=$1`, [approved.gym_member_id]);
ok((await as(U.recA, 'aal2', `select private.can_view_avatar($1) v`, [joiner])).rows[0].v === false, 'con la ficha archivada, el staff ya no ve la foto');
ok((await as(joiner, 'aal1', `select private.can_view_avatar($1) v`, [joiner])).rows[0].v === true, 'el propio socio la sigue viendo');
await db.query(`update public.gym_members set status='active' where id=$1`, [approved.gym_member_id]);
ok((await as(U.recA, 'aal2', `select private.can_view_avatar($1) v`, [joiner])).rows[0].v === true, 'al reactivar la ficha vuelve a verla');
ok((await as(joiner, 'aal1', `select public.clear_my_avatar() old`)).rows[0].old === avatarPath, 'quitar la foto devuelve la ruta para borrarla de Storage');
ok((await db.query(`select avatar_path from public.profiles where user_id=$1`, [joiner])).rows[0].avatar_path === null, 'la foto queda quitada');

// T62 · @usuario, buscador y logo
const slugA = (await db.query(`select slug from public.gyms where id=$1`, [gA])).rows[0].slug;
ok((await err(() => as(U.recA, 'aal2', `select public.set_gym_handle($1,'iron-club')`, [gA])))?.includes('FORBIDDEN'), 'la recepción no cambia el @');
ok((await as(U.ownerA, 'aal2', `select public.set_gym_handle($1,'@Iron-Club') h`, [gA])).rows[0].h === 'iron-club', 'el dueño cambia el @ (sin arroba y en minúscula)');
ok((await as(U.athlete, 'aal1', `select public.resolve_gym_slug($1) s`, [slugA])).rows[0].s === 'iron-club', 'el @ viejo redirige al nuevo');
ok((await err(() => as(U.ownerA, 'aal2', `select public.set_gym_handle($1,'iron-club-2')`, [gA])))?.includes('HANDLE_COOLDOWN'), 'el @ se cambia como mucho una vez cada 30 días');
// B quedó suspendido en un escenario anterior: se activa para probar el @ y se restaura.
const statusB = (await db.query(`select status from public.gyms where id=$1`, [gB])).rows[0].status;
await db.query(`update public.gyms set status='active' where id=$1`, [gB]);
ok((await err(() => as(U.ownerB, 'aal2', `select public.set_gym_handle($1,$2)`, [gB, slugA])))?.includes('HANDLE_TAKEN'), 'nadie toma el @ viejo durante 90 días');
ok((await err(() => as(U.ownerB, 'aal2', `select public.set_gym_handle($1,'iron-club')`, [gB])))?.includes('HANDLE_TAKEN'), 'no se repite un @ en uso');
ok((await err(() => as(U.ownerB, 'aal2', `select public.set_gym_handle($1,'admin')`, [gB])))?.includes('HANDLE_RESERVED'), 'las palabras reservadas no se pueden usar');
ok((await err(() => as(U.ownerB, 'aal2', `select public.set_gym_handle($1,'a')`, [gB])))?.includes('INVALID_INPUT'), 'el @ tiene formato');
await db.query(`update public.gyms set status=$2 where id=$1`, [gB, statusB]);
ok((await err(() => db.query(`insert into public.gyms (organization_id, name, slug, created_by) select organization_id, 'Otro', 'gymbros', created_by from public.gyms where id=$1`, [gB])))?.includes('HANDLE_RESERVED'), 'crear un gimnasio tampoco toma un @ reservado');

await as(U.ownerA, 'aal2', `select public.update_gym_public_profile($1,'Palermo',true,true)`, [gA]);
const foundGyms = (await as(U.athlete, 'aal1', `select public.search_gyms('iron') r`)).rows[0].r;
ok(foundGyms[0]?.slug === 'iron-club' && foundGyms[0].city === 'Palermo', 'el buscador encuentra por @ y muestra la ciudad');
ok(foundGyms.every((g) => Object.keys(g).sort().join() === 'city,logo_path,name,slug'), 'el buscador solo devuelve nombre, @, ciudad y logo');
ok((await as(U.athlete, 'aal1', `select public.search_gyms('%%') r`)).rows[0].r.length === 0, '"%" no devuelve todos los gimnasios');
ok((await err(() => as(U.athlete, 'aal1', `select public.search_gyms('a')`)))?.includes('INVALID_INPUT'), 'la búsqueda pide 2 letras');
ok((await err(() => as(U.athlete, 'aal1', `select public.search_gyms($1)`, ['x'.repeat(41)])))?.includes('INVALID_INPUT'), 'y como mucho 40');
await as(U.ownerA, 'aal2', `select public.update_gym_public_profile($1,'Palermo',false,true)`, [gA]);
ok((await as(U.athlete, 'aal1', `select public.search_gyms('iron') r`)).rows[0].r.length === 0, 'un gimnasio oculto no aparece');
await db.query(`update public.gyms set status='suspended' where id=$1`, [gA]);
await as(U.ownerA, 'aal1', `select 1`);
await db.query(`update public.gyms set listed=true where id=$1`, [gA]);
ok((await as(U.athlete, 'aal1', `select public.search_gyms('iron') r`)).rows[0].r.length === 0, 'un gimnasio suspendido no aparece');
await db.query(`update public.gyms set status='active' where id=$1`, [gA]);

const joiner5 = '00000000-0000-0000-0000-0000000000d5';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'joiner5@x.com',now())`, [joiner5]);
await as(joiner5, 'aal1', `select public.upsert_my_profile('joiner5',true,'t1','p1')`);
ok((await as(joiner5, 'aal1', `select public.request_join_by_handle('iron-club',false) r`)).rows[0].r.status === 'pending', 'pide unirse desde el buscador');
ok((await db.query(`select count(*)::int n from public.gym_join_requests where gym_id=$1 and user_id=$2 and status='pending'`, [gA, joiner5])).rows[0].n === 1, 'queda una solicitud para que la apruebe el gimnasio');
await as(U.ownerA, 'aal2', `select public.update_gym_public_profile($1,null,true,false)`, [gA]);
ok((await err(() => as(U.athlete, 'aal1', `select public.request_join_by_handle('iron-club',false)`)))?.includes('NOT_ACCEPTING'), 'si el dueño apagó las solicitudes, no se puede pedir');
await as(U.ownerA, 'aal2', `select public.update_gym_public_profile($1,null,false,true)`, [gA]);
ok((await err(() => as(U.athlete, 'aal1', `select public.request_join_by_handle('iron-club',false)`)))?.includes('NOT_FOUND'), 'un gimnasio oculto no recibe pedidos del buscador');

ok((await err(() => as(U.ownerA, 'aal2', `select public.set_gym_logo($1,$2)`, [gA, `${gB}/00000000-0000-4000-8000-0000000000cc.jpg`])))?.includes('INVALID_INPUT'), 'el logo va en la carpeta de su gimnasio');
ok((await as(U.ownerA, 'aal2', `select public.set_gym_logo($1,$2) old`, [gA, `${gA}/00000000-0000-4000-8000-0000000000cc.jpg`])).rows[0].old === null, 'el dueño carga el logo');
ok((await err(() => as(U.ownerB, 'aal2', `select public.set_gym_logo($1,null)`, [gA])))?.includes('FORBIDDEN'), 'B no toca el logo de A');

let searchLimit = null;
for (let i = 0; i < 35 && !searchLimit?.includes('RATE_LIMITED'); i++) {
  searchLimit = await err(() => as(U.stranger, 'aal1', `select public.search_gyms('gym')`));
}
ok(searchLimit?.includes('RATE_LIMITED'), 'el buscador tiene tope por minuto');

// T63 · Carnet del socio
const card = (await as(joiner, 'aal1', `select public.get_my_member_card($1) c`, [gA])).rows[0].c;
ok(card.slug === 'iron-club' && card.member_number > 0 && !!card.member_since && !!card.today, 'el socio ve su carnet con número, @ y antigüedad');
ok(['green', 'yellow', 'red'].includes(card.access_status), 'el carnet trae el semáforo');
ok(!('phone_hint' in card) && !('balance' in card), 'el carnet no trae teléfono ni montos');
ok((await err(() => as(joiner, 'aal1', `select public.get_my_member_card($1)`, [gB])))?.includes('FORBIDDEN'), 'no hay carnet de un gimnasio donde no es socio');
ok((await err(() => as(U.ownerA, 'aal2', `select public.get_my_member_card($1)`, [gA])))?.includes('FORBIDDEN'), 'ni el dueño puede pedir el carnet de otro');

// Landing editable desde la Admin
ok((await as(U.admin, 'aal2', `select private.is_platform_superadmin() v`)).rows[0].v === true, 'el superadmin con MFA puede escribir el bucket de la landing');
ok((await as(U.admin, 'aal1', `select private.is_platform_superadmin() v`)).rows[0].v === false, 'sin MFA no');
ok((await as(finUser, 'aal2', `select private.is_platform_superadmin() v`)).rows[0].v === false, 'finanzas no');
ok((await as(U.ownerA, 'aal2', `select private.is_platform_superadmin() v`)).rows[0].v === false, 'un dueño de gimnasio no');
await as(U.admin, 'aal2', `select public.admin_landing_published(3)`);
ok((await db.query(`select count(*)::int n from public.audit_logs where action='admin.landing_publish' and actor_id=$1`, [U.admin])).rows[0].n === 1, 'cada publicación queda auditada');
ok((await err(() => as(finUser, 'aal2', `select public.admin_landing_published(0)`)))?.includes('FORBIDDEN'), 'finanzas no publica la landing');
ok((await err(() => as(U.admin, 'aal1', `select public.admin_landing_published(0)`)))?.includes('MFA_REQUIRED'), 'publicar pide MFA');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_landing_published(-1)`)))?.includes('INVALID_INPUT'), 'el conteo de imágenes se valida');

// Arreglos de la auditoría del 11/11/2026
await db.query(`update public.gyms set status='active' where id=$1`, [gA]);
await db.query(`update public.gym_settings set invoice_lead_days=7 where gym_id=$1`, [gA]);
const { randomBytes } = await import('node:crypto');
const newMember = async (name) =>
  (await as(U.recA, 'aal2', `select public.create_gym_member($1,$2,'v1:k:n:c:t',$3,'12') r`, [gA, name, randomBytes(32).toString('hex')])).rows[0].r.gym_member_id;
const liveInvoices = async (ms) =>
  (await db.query(`select count(*)::int n from public.invoices where membership_id=$1 and voided_at is null`, [ms])).rows[0].n;

const fixedPlan = (await as(U.ownerA, 'aal2', `select public.create_gym_plan($1,'Día 1',null,'month',1,'fixed_day',1,20000,current_date) id`, [gA])).rows[0].id;
const fixedMs = (await as(U.recA, 'aal2', `select public.create_membership($1,$2,$3,current_date) id`, [gA, await newMember('Día fijo'), fixedPlan])).rows[0].id;
ok((await liveInvoices(fixedMs)) >= 1, 'un plan de día fijo creado hoy da de alta y emite la primera cuota');

const monthly = (await as(U.ownerA, 'aal2', `select public.create_gym_plan($1,'Mensual auditoría',null,'month',1,'start_date',null,10000,current_date - 30) id`, [gA])).rows[0].id;
const cancelMs = (await as(U.recA, 'aal2', `select public.create_membership($1,$2,$3,current_date - 25) id`, [gA, await newMember('Se va'), monthly])).rows[0].id;
ok((await liveInvoices(cancelMs)) === 2, 'con 7 días de anticipación ya salió la cuota del período siguiente');
await as(U.recA, 'aal2', `select public.cancel_membership($1,$2,current_date,'${ENC("se mudó")}')`, [gA, cancelMs]);
ok((await liveInvoices(cancelMs)) === 1, 'la baja anula la cuota sin pagos del período siguiente y deja la del período en curso');
const pauseMs = (await as(U.recA, 'aal2', `select public.create_membership($1,$2,$3,current_date - 25) id`, [gA, await newMember('Se pausa'), monthly])).rows[0].id;
await as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date + 1,current_date + 40)`, [gA, pauseMs]);
ok((await liveInvoices(pauseMs)) === 1, 'la pausa anula la cuota ya emitida de un período que cae adentro');
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date + 30,current_date + 90)`, [gA, pauseMs])))?.includes('ALREADY_EXISTS'), 'reprogramar la pausa pide reanudar antes, así la cuota anulada no se pierde');
// Auditoría 4, A5: reanudar devuelve la cuota; pausar y reanudar ya no la borra.
await as(U.recA, 'aal2', `select public.clear_membership_pause($1,$2)`, [gA, pauseMs]);
ok((await liveInvoices(pauseMs)) === 2, 'reanudar devuelve la cuota que anuló la pausa');
ok((await db.query(`select metadata->>'invoices_revived' n from public.audit_logs where action='membership.pause_clear' and target_id=$1`, [pauseMs])).rows[0].n === '1', 'y la auditoría dice cuántas volvieron');
await as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date + 1,current_date + 40)`, [gA, pauseMs]);
// Revisión A4: la cuota vencida que revive al reanudar tiene la gracia del recargo desde ese día, no desde su vencimiento.
await db.transaction(async (tx) => {
  await tx.query(`update public.gym_settings set late_fee_type='fixed', late_fee_value=1000, late_fee_after_days=5 where gym_id=$1`, [gA]);
  const member = (await tx.query(`insert into public.gym_members (gym_id, display_name, source, status) values ($1,'Reanuda vencida','manual','active') returning id`, [gA])).rows[0].id;
  const ms = (await tx.query(`insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
    values ($1,$2,$3,current_date - 10,current_date - 10) returning id`, [gA, member, monthly])).rows[0].id;
  await tx.query(`select private.emit_invoices_for_membership($1)`, [ms]);
  // La cuota salió hace 10 días y la pausa que arrancó ese día la anuló.
  await tx.query(`alter table public.invoices disable trigger invoices_guard`);
  await tx.query(`update public.invoices set created_at = now() - interval '10 days', voided_at = now(), void_reason = 'Pausa del plan' where membership_id=$1`, [ms]);
  await tx.query(`alter table public.invoices enable trigger invoices_guard`);
  await tx.query(`update public.memberships set paused_from = current_date - 10, paused_until = current_date + 20 where id=$1`, [ms]);
  await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U.recA, aal: 'aal2', role: 'authenticated' })]);
  await tx.query(`set local role authenticated`);
  await tx.query(`select public.clear_membership_pause($1,$2)`, [gA, ms]);
  await tx.query(`reset role`);
  const fees = async () =>
    (await tx.query(`select count(*)::int n from public.invoice_adjustments a join public.invoices i on i.id = a.invoice_id where i.membership_id=$1 and a.kind='late_fee'`, [ms])).rows[0].n;
  const open = (await tx.query(`select count(*)::int n from public.invoice_balances where membership_id=$1 and status='open'`, [ms])).rows[0].n;
  await tx.query(`select private.job_apply_late_fees()`);
  ok(open === 1 && (await fees()) === 0, 'la cuota que revive al reanudar no recibe el recargo esa misma noche');
  await tx.query(`update public.memberships set pause_resumed_on = current_date - 6 where id=$1`, [ms]);
  await tx.query(`select private.job_apply_late_fees()`);
  ok((await fees()) === 1, 'pasada la gracia desde que revivió, el recargo sale');
  await tx.rollback();
});

ok((await err(() => as(U.ownerA, 'aal2', `select public.schedule_price_increase($1,array[$2]::uuid[],10,current_date + 3,1,false)`, [gA, monthly])))?.includes('PRICE_IN_LEAD_WINDOW'), 'un aumento dentro de la ventana de emisión se rechaza');
ok((await err(() => as(U.ownerA, 'aal2', `select public.preview_price_increase($1,array[$2]::uuid[],10,current_date + 3,1)`, [gA, monthly])))?.includes('PRICE_IN_LEAD_WINDOW'), 'la vista previa también lo avisa');
ok(!!(await as(U.ownerA, 'aal2', `select public.schedule_price_increase($1,array[$2]::uuid[],10,current_date + 8,1,false) r`, [gA, monthly])).rows[0].r, 'después de la ventana sí se programa');

const bigNumber = await newMember('Número máximo');
await as(U.ownerA, 'aal2', `select public.set_member_number($1,$2,9999999,'${ENC("el de papel")}')`, [gA, bigNumber]);
const afterMax = await newMember('Después del máximo');
ok((await db.query(`select member_number from public.gym_members where id=$1`, [afterMax])).rows[0].member_number < 9999999, 'con el 9999999 cargado se puede seguir dando de alta');

const oldDue = JSON.stringify([
  { row: 1, display_name: 'Debe desde agosto', phone_hmac: randomBytes(32).toString('hex'), phone_enc: 'v1:k:n:c:t', phone_hint: '5555',
    plan_id: monthly, next_due_date: '2001-08-01', decision: 'create' },
  { row: 2, display_name: 'Al día', phone_hmac: randomBytes(32).toString('hex'), phone_enc: 'v1:k:n:c:t', phone_hint: '6666', decision: 'create' },
]);
const oldImport = (await as(U.recA, 'aal2', `select public.import_members_commit($1,gen_random_uuid(),$2::jsonb) r`, [gA, oldDue])).rows[0].r;
ok(oldImport.created === 2 && oldImport.no_plan === 1, 'una fecha de pago vieja deja la ficha sin plan y no corta la importación: ' + JSON.stringify(oldImport));

const smallInvoice = (await as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2001-05-01','2001-05-31','2001-06-10',1000) r`, [gA])).rows[0].r.invoice_id;
ok((await err(() => as(finUser, 'aal2', `select public.admin_register_saas_payment($1,1500,'transfer',now(),null,gen_random_uuid())`, [smallInvoice])))?.includes('PAYMENT_EXCEEDS_BALANCE'), 'un pago SaaS no supera el saldo de la factura');
ok((await as(finUser, 'aal2', `select public.admin_register_saas_payment($1,1000,'transfer',now(),null,gen_random_uuid()) r`, [smallInvoice])).rows[0].r.duplicate === false, 'el saldo exacto sí entra');

const listed = (await as(finUser, 'aal2', `select public.admin_list_saas_invoices(null,null,200,0) r`)).rows[0].r;
ok(listed.length > 1 && listed[0].due_date >= listed[listed.length - 1].due_date, 'las facturas SaaS salen de la más nueva a la más vieja');

// Arreglos de la auditoría integral (migración 20261116000001)
const privateOpen = (await db.query(`select p.oid::regprocedure::text f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private' and p.prokind = 'f'
    and p.proname not in ('has_gym_role','is_gym_staff','is_linked_member','owns_gym_member','can_view_avatar','is_platform_superadmin','try_uuid')
    and has_function_privilege('authenticated', p.oid, 'EXECUTE')`)).rows.map((r) => r.f);
ok(privateOpen.length === 0, 'authenticated solo ejecuta los helpers de private que usan las políticas: ' + privateOpen.join(', '));
ok((await err(() => as(U.recA, 'aal2', `select private.audit('x.y', $1, 'gym', $1)`, [gA])))?.includes('permission denied'), 'un usuario no escribe auditoría a mano');

const priceId = (await as(U.ownerA, 'aal2', `select public.set_plan_price($1,$2,12345.67,current_date + 60) id`, [gA, monthly])).rows[0].id;
ok(!!priceId, 'set_plan_price devuelve el id del precio');
ok((await db.query(`select count(*)::int n from public.audit_logs where action='plan.price_set' and target_id=$1`, [priceId])).rows[0].n === 1, 'y queda auditado');
ok((await err(() => as(U.ownerA, 'aal2', `select public.set_plan_price($1,$2,12000,current_date + 3)`, [gA, monthly])))?.includes('PRICE_IN_LEAD_WINDOW'), 'set_plan_price respeta la ventana de emisión');
ok((await err(() => as(U.ownerA, 'aal2', `select public.set_plan_price($1,$2,10000000000,current_date + 61)`, [gA, monthly])))?.includes('INVALID_INPUT'), 'set_plan_price acota el monto');

ok((await err(() => as(U.recA, 'aal2', `select public.reveal_member_contact($1,$2,null)`, [gA, m1id])))?.includes('INVALID_INPUT'), 'revelar un contacto sin decir cuál se rechaza');
ok((await err(() => as(U.ownerB, 'aal1', `select public.set_my_phone('v1:k:n:c:t',null,null)`)))?.includes('INVALID_INPUT'), 'set_my_phone con nulos da INVALID_INPUT');
const nullRound = (await as(U.ownerA, 'aal2', `select public.preview_price_increase($1,array[$2]::uuid[],10,current_date + 20,null) r`, [gA, monthly])).rows[0].r;
ok(nullRound[0].new_amount != null, 'la vista previa con redondeo nulo calcula el monto');
const nullRoundSaved = (await as(U.ownerA, 'aal2', `select public.schedule_price_increase($1,array[$2]::uuid[],10,current_date + 90,null,false) r`, [gA, monthly])).rows[0].r;
ok(nullRoundSaved[0].new_amount != null, 'y el aumento con redondeo nulo se guarda con monto');

for (const t of ['audit_logs', 'saas_payments', 'gym_status_events'])
  ok((await err(() => db.query(`truncate public.${t} cascade`)))?.includes('IMMUTABLE_ROW'), t + ' no se vacía con TRUNCATE');

const archivedMember = await newMember('Archivada con invitación');
const archivedToken = (await as(U.recA, 'aal2', `select public.create_member_invite($1,$2) t`, [gA, archivedMember])).rows[0].t;
await as(U.recA, 'aal2', `select public.archive_gym_member($1,$2,'${ENC("se dio de baja")}')`, [gA, archivedMember]);
ok((await err(() => as(U.ownerB, 'aal1', `select public.accept_member_invite($1)`, [archivedToken])))?.includes('TOKEN_INVALID'), 'la invitación de una ficha archivada ya no vincula');

await db.query(`update public.memberships set paused_from = current_date - 20, paused_until = current_date - 10 where id=$1`, [pauseMs]);
await as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date + 50,current_date + 60)`, [gA, pauseMs]);
ok((await db.query(`select paused_from = current_date + 50 as ok from public.memberships where id=$1`, [pauseMs])).rows[0].ok === true, 'una pausa ya terminada no bloquea la siguiente');
await db.query(`update public.memberships set paused_from = current_date - 1, paused_until = current_date + 5 where id=$1`, [pauseMs]);
ok((await err(() => as(U.recA, 'aal2', `select public.pause_membership($1,$2,current_date + 50,current_date + 60)`, [gA, pauseMs])))?.includes('ALREADY_EXISTS'), 'una pausa en curso no se pisa');

// Plan de mejoras (migración 20261117000001)
// P1-03 · La deuda de la ficha la suma Postgres: sin anuladas y sin el tope de 24 cuotas.
const debtMember = await newMember('Debe muchas cuotas');
const debtMs = (await as(U.recA, 'aal2', `select public.create_membership($1,$2,$3,current_date - 25) id`, [gA, debtMember, monthly])).rows[0].id;
const debtInvoices = (await db.query(`select id from public.invoices where membership_id=$1 order by period_index`, [debtMs])).rows;
await as(U.ownerA, 'aal2', `select public.void_invoice($1,$2,'${ENC("cargada por error")}')`, [gA, debtInvoices[1].id]);
const debtSums = async () =>
  (await db.query(`select coalesce(sum(amount) filter (where voided_at is null),0)::numeric(12,2)::text live,
                          coalesce(sum(amount),0)::numeric(12,2)::text total
                     from public.invoices where membership_id=$1`, [debtMs])).rows[0];
const debtFicha = async () => (await as(U.recA, 'aal2', `select public.get_gym_member($1,$2) r`, [gA, debtMember])).rows[0].r;
const debtOne = await debtSums();
ok(debtInvoices.length === 2 && debtOne.live !== debtOne.total && (await debtFicha()).balance_due === debtOne.live,
  'la deuda de la ficha cuenta la cuota abierta y no la anulada');
await db.query(`insert into public.invoices (gym_id,gym_member_id,membership_id,period_index,period_start,period_end,due_date,amount,currency,plan_price_id)
  select i.gym_id,i.gym_member_id,i.membership_id,100+n,date '2001-01-01'+n*31,date '2001-01-01'+n*31+30,date '2001-01-01'+n*31,100,i.currency,i.plan_price_id
    from public.invoices i, generate_series(1,30) n where i.id=$1`, [debtInvoices[0].id]);
const debtMany = await debtFicha();
const debtManySums = await debtSums();
// 20261208000009 · La ficha trae todas las abiertas (la pantalla las cuenta y desde ahí se anulan), ordenadas.
const debtOpenIds = async () =>
  (await db.query(`select invoice_id from public.invoice_balances where gym_member_id=$1 and status in ('open','partial')`, [debtMember])).rows.map((r) => r.invoice_id).sort();
const fichaOpenIds = (f) => f.invoices.filter((i) => i.status === 'open' || i.status === 'partial').map((i) => i.invoice_id).sort();
const byDueDesc = (f) => f.invoices.every((i, k, a) => k === 0 || a[k - 1].due_date >= i.due_date);
const debtManyOpen = await debtOpenIds();
ok(debtManyOpen.length > 24 && JSON.stringify(fichaOpenIds(debtMany)) === JSON.stringify(debtManyOpen) && byDueDesc(debtMany)
   && debtMany.balance_due === debtManySums.live && Number(debtManySums.live) === Number(debtOne.live) + 3000,
  'con más de 24 cuotas abiertas la ficha las trae todas y la deuda las suma: ' + fichaOpenIds(debtMany).length + ' de ' + debtManyOpen.length);
const debtInList = (await as(U.recA, 'aal2', `select public.search_gym_members($1,'Debe muchas cuotas',null) r`, [gA])).rows[0].r[0];
// Todas sus cuotas abiertas ya vencieron: el saldo de la ficha y la deuda vencida de la lista coinciden.
ok(Number(debtInList.balance_due) === Number(debtMany.balance_due), 'la deuda de la ficha coincide con la de la lista');
// Con las 25 más nuevas anuladas, las abiertas viejas no quedan tapadas por el tope de 24 (antes: «0 por pagar»).
for (const { id } of (await db.query(`select invoice_id id from public.invoice_balances where gym_member_id=$1 and status='open' order by due_date desc limit 25`, [debtMember])).rows)
  await as(U.ownerA, 'aal2', `select public.void_invoice($1,$2,'${ENC("cargada por error")}')`, [gA, id]);
const debtVoided = await debtFicha();
const debtVoidedOpen = await debtOpenIds();
ok(debtVoidedOpen.length === debtManyOpen.length - 25 && JSON.stringify(fichaOpenIds(debtVoided)) === JSON.stringify(debtVoidedOpen)
   && debtVoided.invoices.length === debtVoidedOpen.length + 24 && byDueDesc(debtVoided),
  'con las últimas cuotas anuladas, la ficha sigue trayendo las abiertas viejas: ' + fichaOpenIds(debtVoided).length + ' de ' + debtVoidedOpen.length);

// P2-13 · Push: solo los servicios de push reales.
for (const badEndpoint of ['https://ejemplo.com/push/abc', 'https://fcm.googleapis.com.evil.com/fcm/send/abc', 'https://evil.com/@fcm.googleapis.com/abc'])
  ok((await err(() => as(U.athlete, 'aal1', `select public.save_push_subscription($1,repeat('B', 60),'auth-secreto-1')`, [badEndpoint])))?.includes('INVALID_INPUT'), 'push rechaza ' + badEndpoint);
const goodEndpoints = ['https://fcm.googleapis.com/fcm/send/plan1', 'https://updates.push.services.mozilla.com/wpush/v2/plan2',
  'https://db5p.notify.windows.com/w/?token=plan3', 'https://web.push.apple.com/plan4'];
for (const goodEndpoint of goodEndpoints)
  ok((await err(() => as(U.athlete, 'aal1', `select public.save_push_subscription($1,repeat('B', 60),'auth-secreto-1')`, [goodEndpoint]))) === null, 'push acepta ' + goodEndpoint);
ok((await db.query(`select count(*)::int n from public.push_subscriptions where endpoint = any($1)`, [goodEndpoints])).rows[0].n === 4, 'FCM, Mozilla, Windows y Apple quedan guardados');

// P2-12 · Un aviso 'sending' con los intentos agotados y el lock vencido pasa a 'failed'.
const zombieRow = async (key, lock) =>
  (await db.query(`insert into public.notification_deliveries (user_id,channel,template,status,attempts,dedupe_key,locked_until)
    values ($1,'push','zombie_test.v1','sending',5,$2,now() + $3::interval) returning id`, [U.athlete, key, lock])).rows[0].id;
const zombieId = await zombieRow('zombie-vencido', '-1 hour');
const lockedId = await zombieRow('zombie-en-curso', '1 hour');
await db.transaction(async (tx) => {
  await tx.query('set local role service_role');
  await tx.query(`select * from public.svc_claim_deliveries(1)`);
});
const zombieAfter = (await db.query(`select status, last_error from public.notification_deliveries where id=$1`, [zombieId])).rows[0];
ok(zombieAfter.status === 'failed' && !!zombieAfter.last_error, 'el aviso zombi pasa a failed: ' + zombieAfter.status);
ok((await db.query(`select status from public.notification_deliveries where id=$1`, [lockedId])).rows[0].status === 'sending', 'el aviso que todavía está en curso no se toca');

// P2-08 · Una factura SaaS anulada deja volver a emitir el período; dos vigentes no.
const reissueSql = `select public.admin_issue_saas_invoice($1,'2001-07-01','2001-07-31','2001-08-10',1000) r`;
const reissueFirst = (await as(finUser, 'aal2', reissueSql, [gA])).rows[0].r.invoice_id;
ok((await err(() => as(finUser, 'aal2', reissueSql, [gA])))?.includes('ALREADY_EXISTS'), 'con una vigente el período no se repite');
await as(finUser, 'aal2', `select public.admin_void_saas_invoice($1,'${ENC("factura de prueba mal emitida")}')`, [reissueFirst]);
const reissueSecond = (await as(finUser, 'aal2', reissueSql, [gA])).rows[0].r.invoice_id;
ok(!!reissueSecond && reissueSecond !== reissueFirst, 'después de anular se vuelve a emitir el mismo período');
ok((await err(() => as(finUser, 'aal2', reissueSql, [gA])))?.includes('ALREADY_EXISTS'), 'y la segunda vigente vuelve a bloquear');
ok((await err(() => db.query(`insert into public.saas_invoices (gym_id,plan_code,period_start,period_end,due_date,amount,issued_by)
  select gym_id,plan_code,period_start,period_end,due_date,amount,issued_by from public.saas_invoices where id=$1`, [reissueSecond])))?.includes('saas_invoices_one_live_per_period'),
  'el índice único impide dos facturas vigentes del mismo período');

// Ficha del gimnasio en la Admin: datos del gimnasio y conteos, nada de los socios.
const fullDetail = (await as(U.admin, 'aal2', `select public.admin_gym_detail($1) d`, [gA])).rows[0].d;
const detailOldKeys = ['gym_id', 'name', 'slug', 'status', 'timezone', 'created_at', 'plan_code', 'plan_name', 'subscription_status',
  'trial_ends_on', 'current_period_end', 'price_override', 'monthly_price', 'active_members', 'max_active_members', 'staff_count',
  'branch_count', 'invoices'];
const detailNewKeys = ['city', 'currency', 'listed', 'join_from_search', 'has_logo', 'member_records_active', 'member_records_archived',
  'members_linked', 'members_new_30d', 'checkins_7d', 'checkins_30d', 'last_checkin_at', 'join_requests_pending', 'active_plans',
  'staff_by_role', 'last_activity_at',
  'discount_percent', 'discount_until', 'over_limit_since', 'write_block', 'promos', 'early_access',
  'courtesy_from', 'courtesy_until', 'courtesy_active', 'effective_plan_name', 'effective_max_active_members',
  'chain'];
// Lista cerrada: una clave nueva (un monto o un dato de socios) hace fallar este escenario.
ok(JSON.stringify(Object.keys(fullDetail).sort()) === JSON.stringify([...detailOldKeys, ...detailNewKeys].sort()),
  'la ficha del gimnasio trae las claves de siempre más las nuevas, y ninguna otra: ' + Object.keys(fullDetail).join(','));
const detailSql = (await db.query(`select
    (select count(*)::int from public.gym_members where gym_id=$1 and status='active') active,
    (select count(*)::int from public.gym_members where gym_id=$1 and status='archived') archived,
    (select count(*)::int from public.gym_members where gym_id=$1 and status='active' and user_id is not null) linked,
    (select count(*)::int from public.checkins where gym_id=$1 and created_at >= now() - interval '7 days') checkins7,
    (select count(*)::int from public.checkins where gym_id=$1 and created_at >= now() - interval '30 days') checkins30,
    (select count(*)::int from public.checkins where gym_id=$1) checkins,
    (select count(*)::int from public.gym_join_requests where gym_id=$1 and status='pending') pending,
    (select count(*)::int from public.gym_plans where gym_id=$1 and active) plans`, [gA])).rows[0];
ok(fullDetail.member_records_active === detailSql.active && fullDetail.member_records_archived === detailSql.archived
  && fullDetail.members_linked === detailSql.linked && fullDetail.members_new_30d === detailSql.active + detailSql.archived && detailSql.archived >= 1,
  'la ficha del gimnasio cuenta fichas activas, archivadas, vinculadas y altas');
ok(fullDetail.checkins_30d === detailSql.checkins30 && fullDetail.checkins_7d === detailSql.checkins7 && detailSql.checkins >= 1
  && (detailSql.checkins === 0) === (fullDetail.last_checkin_at === null), 'cuenta los check-ins y el último');
ok(fullDetail.join_requests_pending === detailSql.pending && fullDetail.active_plans === detailSql.plans && detailSql.plans >= 1,
  'cuenta pedidos pendientes y planes activos (solo la cantidad)');
ok(Object.values(fullDetail.staff_by_role).reduce((a, b) => a + b, 0) === fullDetail.staff_count && fullDetail.staff_by_role.owner >= 1,
  'el staff por rol suma el total');
ok(fullDetail.last_activity_at !== null && fullDetail.currency === 'ARS' && typeof fullDetail.listed === 'boolean', 'trae el perfil y la última actividad');
const detailNames = (await db.query(`select display_name from public.gym_members where gym_id=$1`, [gA])).rows.map((r) => r.display_name);
ok(detailNames.length > 0 && detailNames.every((n) => !JSON.stringify(fullDetail).includes(n)), 'la ficha del gimnasio no trae nombres de socios');

// P2-18 · Cobertura de RPC que no tenían escenario propio.
// checkin_manual: recepción registra el ingreso; sucursal y socio tienen que ser de ese gimnasio.
const covMember = (await db.query(`select id from public.gym_members where gym_id=$1 and status='active' order by created_at limit 1`, [gA])).rows[0].id;
const covArchived = (await db.query(`select id from public.gym_members where gym_id=$1 and status='archived' limit 1`, [gA])).rows[0].id;
const covMemberB = (await db.query(`insert into public.gym_members (gym_id, display_name, source, status) values ($1,'Socio de B','manual','active') returning id`, [gB])).rows[0].id;
const covCheckin = (await as(U.recA, 'aal2', `select public.checkin_manual($1,$2,$3) r`, [gA, covMember, branchA])).rows[0].r;
const covCheckinRow = (await db.query(`select method, access_status, created_by, gym_id, branch_id, gym_member_id from public.checkins where id=$1`, [covCheckin.checkin_id])).rows[0];
ok(['green', 'yellow', 'red'].includes(covCheckin.status) && covCheckinRow?.method === 'manual' && covCheckinRow.access_status === covCheckin.status
  && covCheckinRow.created_by === U.recA && covCheckinRow.gym_id === gA && covCheckinRow.branch_id === branchA && covCheckinRow.gym_member_id === covMember,
  'recepción registra un ingreso manual con el semáforo del socio: ' + JSON.stringify(covCheckin));
ok((await db.query(`select private.member_access_status($1) s`, [covMember])).rows[0].s === covCheckin.status, 'el semáforo del ingreso es el de la base');
ok((await err(() => as(invited, 'aal2', `select public.checkin_manual($1,$2,$3)`, [gA, covMember, branchA])))?.includes('FORBIDDEN'), 'el entrenador no registra ingresos');
ok((await err(() => as(U.ownerB, 'aal2', `select public.checkin_manual($1,$2,$3)`, [gA, covMember, branchA])))?.includes('FORBIDDEN'), 'otro gimnasio no registra ingresos en A');
ok((await err(() => as(U.recA, 'aal1', `select public.checkin_manual($1,$2,$3)`, [gA, covMember, branchA])))?.includes('MFA_REQUIRED'), 'el ingreso manual pide MFA');
ok((await err(() => as(U.recA, 'aal2', `select public.checkin_manual($1,$2,$3)`, [gA, covMember, branchB])))?.includes('NOT_FOUND'), 'no acepta la sucursal de otro gimnasio');
ok((await err(() => as(U.recA, 'aal2', `select public.checkin_manual($1,$2,$3)`, [gA, covMemberB, branchA])))?.includes('NOT_FOUND'), 'no acepta el socio de otro gimnasio');
ok((await err(() => as(U.recA, 'aal2', `select public.checkin_manual($1,$2,$3)`, [gA, covArchived, branchA])))?.includes('NOT_FOUND'), 'no registra el ingreso de una ficha archivada');
ok((await err(() => as(U.recA, 'aal2', `select public.checkin_manual($1,null,$2)`, [gA, branchA])))?.includes('NOT_FOUND'), 'sin socio no hay ingreso');
const covGymStatus = (await db.query(`select status from public.gyms where id=$1`, [gA])).rows[0].status;
await db.query(`update public.gyms set status='suspended' where id=$1`, [gA]);
ok((await err(() => as(U.recA, 'aal2', `select public.checkin_manual($1,$2,$3)`, [gA, covMember, branchA])))?.includes('GYM_NOT_WRITABLE'), 'un gimnasio suspendido no registra ingresos');
await db.query(`update public.gyms set status=$2 where id=$1`, [gA, covGymStatus]);

// Insignias: tocar veinte veces el ingreso en recepción el mismo día es un solo entrenamiento (un nivel, un aviso).
const bdgUser = '00000000-0000-0000-0000-0000000000b8';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'insignias@x.com',now())`, [bdgUser]);
const bdgMember = (await db.query(`insert into public.gym_members (gym_id, user_id, display_name, source, status) values ($1,$2,'Insignias','manual','active') returning id`, [gA, bdgUser])).rows[0].id;
for (let i = 0; i < 20; i++) await as(U.recA, 'aal2', `select public.checkin_manual($1,$2,$3)`, [gA, bdgMember, branchA]);
const bdgValues = Object.fromEntries((await db.query(`select badge, value from private.badge_values($1)`, [bdgMember])).rows.map((r) => [r.badge, r.value]));
const bdgEarned = (await db.query(`select badge, level from public.member_badges where gym_member_id=$1`, [bdgMember])).rows;
ok(bdgValues.visits === 1 && bdgValues.month === 1 && bdgEarned.length === 1 && bdgEarned[0].badge === 'visits',
  'veinte ingresos el mismo día son un solo entrenamiento: ' + JSON.stringify({ bdgValues, bdgEarned }));
ok((await db.query(`select count(*)::int n from public.notifications where user_id=$1 and template='badge_earned.v1'`, [bdgUser])).rows[0].n === 1,
  'y un solo aviso de insignia');

// my_workspaces: lo que la app usa para decidir a dónde manda a cada uno. Solo lo propio y lo activo.
const covWsOwner = (await as(U.ownerA, 'aal2', `select public.my_workspaces() w`)).rows[0].w;
ok(covWsOwner.user_id === U.ownerA && covWsOwner.aal === 'aal2' && covWsOwner.has_profile === true && covWsOwner.platform_role === null
  && covWsOwner.staff.length === 1 && covWsOwner.staff[0].gym_id === gA && covWsOwner.staff[0].role === 'owner' && typeof covWsOwner.staff[0].slug === 'string',
  'el dueño ve su gimnasio y su rol: ' + JSON.stringify(covWsOwner));
ok(JSON.stringify(Object.keys(covWsOwner).sort()) === JSON.stringify(['aal', 'has_mfa', 'has_phone', 'has_profile', 'memberships', 'platform_role', 'staff', 'user_id']),
  'my_workspaces no trae claves de más');
ok(covWsOwner.has_mfa === false && covWsOwner.staff[0].mfa_ok === true && typeof covWsOwner.staff[0].mfa_required_from === 'string',
  'my_workspaces trae el estado del segundo factor');
const covWsRec = (await as(U.recA, 'aal1', `select public.my_workspaces() w`)).rows[0].w;
ok(covWsRec.staff[0].mfa_ok === false, 'fuera de la gracia y sin aal2, mfa_ok es false');
ok((await as(U.ownerA, 'aal1', `select count(*)::int n from public.gyms where id=$1`, [gA])).rows[0].n === 1,
  'en la gracia, el dueño ve su gimnasio con aal1');
const covWsAthlete = (await as(U.athlete, 'aal1', `select public.my_workspaces() w`)).rows[0].w;
const covAthleteFichas = (await db.query(`select id from public.gym_members where user_id=$1 and status='active' order by id`, [U.athlete])).rows.map((r) => r.id);
ok(covWsAthlete.aal === 'aal1' && covWsAthlete.staff.length === 0 && covAthleteFichas.length >= 1
  && JSON.stringify(covWsAthlete.memberships.map((m) => m.gym_member_id).sort()) === JSON.stringify(covAthleteFichas),
  'el socio ve sus fichas activas y ningún rol de staff');
ok(covWsAthlete.has_phone === ((await db.query(`select count(*)::int n from public.user_contacts where user_id=$1 and kind='phone'`, [U.athlete])).rows[0].n === 1),
  'has_phone refleja el teléfono cargado');
const covWsStranger = (await as(U.stranger, 'aal1', `select public.my_workspaces() w`)).rows[0].w;
ok(covWsStranger.has_profile === false && covWsStranger.has_phone === false && covWsStranger.staff.length === 0 && covWsStranger.memberships.length === 0
  && covWsStranger.platform_role === null, 'una cuenta sin nada no ve ningún espacio');
// Un staff revocado y una ficha archivada dejan de aparecer.
const covGone = '00000000-0000-0000-0000-0000000000c9';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'cov-gone@x.com',now())`, [covGone]);
await db.query(`insert into public.gym_staff (gym_id, user_id, role, status, revoked_at) values ($1,$2,'reception','revoked',now())`, [gA, covGone]);
await db.query(`insert into public.gym_members (gym_id, user_id, display_name, source, status) values ($1,$2,'Ficha archivada','manual','archived')`, [gB, covGone]);
const covWsGone = (await as(covGone, 'aal2', `select public.my_workspaces() w`)).rows[0].w;
ok(covWsGone.staff.length === 0 && covWsGone.memberships.length === 0, 'un staff revocado y una ficha archivada no abren ningún espacio');
ok((await as(U.admin, 'aal2', `select public.my_workspaces() w`)).rows[0].w.platform_role === 'superadmin'
  && (await as(sopUser, 'aal2', `select public.my_workspaces() w`)).rows[0].w.platform_role === 'support', 'trae el rol de plataforma');

// admin_set_platform_staff: solo un superadmin con MFA; valida rol y usuario; queda auditado.
const covStaff = '00000000-0000-0000-0000-0000000000a3';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'cov-staff@x.com',now())`, [covStaff]);
const covSupers = async () => (await db.query(`select count(*)::int n from public.platform_staff where role='superadmin' and active`)).rows[0].n;
ok((await err(() => as(sopUser, 'aal2', `select public.admin_set_platform_staff($1,'readonly',true)`, [covStaff])))?.includes('FORBIDDEN'), 'soporte no da de alta al equipo');
ok((await err(() => as(finUser, 'aal2', `select public.admin_set_platform_staff($1,'readonly',true)`, [covStaff])))?.includes('FORBIDDEN'), 'finanzas tampoco');
ok((await err(() => as(U.ownerA, 'aal2', `select public.admin_set_platform_staff($1,'superadmin',true)`, [U.ownerA])))?.includes('FORBIDDEN'), 'el dueño de un gimnasio no se hace superadmin');
ok((await err(() => as(U.admin, 'aal1', `select public.admin_set_platform_staff($1,'readonly',true)`, [covStaff])))?.includes('MFA_REQUIRED'), 'el alta de equipo pide MFA');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_set_platform_staff(null,'readonly',true)`)))?.includes('INVALID_INPUT'), 'el alta de equipo pide un usuario');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'owner',true)`, [covStaff])))?.includes('INVALID_INPUT'), 'rechaza un rol que no existe');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'readonly',null)`, [covStaff])))?.includes('INVALID_INPUT'), 'el alta de equipo pide el estado');
ok((await db.query(`select count(*)::int n from public.platform_staff where user_id=$1`, [covStaff])).rows[0].n === 0, 'los rechazos no dejan ninguna fila');
// Sin factor verificado no se da acceso (con la contraseña sola alguien activaría el suyo); desactivar sí anda.
const covNoMfa = '00000000-0000-0000-0000-0000000000a4';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'cov-sin-2fa@x.com',now())`, [covNoMfa]);
const covDetail = async (sql) => { try { await as(U.admin, 'aal2', sql, [covNoMfa]); return null; } catch (e) { return `${e.message}:${e.detail}`; } };
ok((await covDetail(`select public.admin_set_platform_staff($1,'superadmin',true)`)) === 'INVALID_INPUT:no_mfa', 'sin factor verificado no se da acceso a la Admin');
await db.query(`insert into auth.mfa_factors(user_id,status) values ($1,'unverified')`, [covNoMfa]);
ok((await covDetail(`select public.admin_set_platform_staff($1,'readonly',true)`)) === 'INVALID_INPUT:no_mfa', 'un factor sin verificar tampoco alcanza');
ok((await db.query(`select count(*)::int n from public.platform_staff where user_id=$1`, [covNoMfa])).rows[0].n === 0, 'sin factor no queda ninguna fila');
ok((await covDetail(`select public.admin_set_platform_staff($1,'readonly',false)`)) === null
  && (await db.query(`select active from public.platform_staff where user_id=$1`, [covNoMfa])).rows[0]?.active === false, 'desactivar anda aunque no tenga factor');
await db.query(`insert into auth.mfa_factors(user_id,status) values ($1,'verified'),($2,'verified'),($3,'verified')`, [covStaff, adminTwo, U.admin]);
await as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'readonly',true)`, [covStaff]);
await as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'support',false)`, [covStaff]);
const covStaffRows = (await db.query(`select role, active from public.platform_staff where user_id=$1`, [covStaff])).rows;
ok(covStaffRows.length === 1 && covStaffRows[0].role === 'support' && covStaffRows[0].active === false, 'el alta y el cambio dejan una sola fila con el último rol y estado');
const covStaffAudit = (await db.query(`select actor_id, actor_kind, metadata from public.audit_logs where action='admin.platform_staff_set' and target_id=$1 order by occurred_at`, [covStaff])).rows;
ok(covStaffAudit.length === 2 && covStaffAudit.every((row) => row.actor_id === U.admin && row.actor_kind === 'platform')
  && covStaffAudit[1].metadata.role === 'support' && covStaffAudit[1].metadata.active === false, 'cada cambio del equipo queda auditado');
ok((await err(() => as(covStaff, 'aal2', `select public.admin_list_gyms()`)))?.includes('FORBIDDEN'), 'una cuenta de equipo desactivada no entra a la Admin');

// "Siempre queda un superadmin activo": nadie se baja a sí mismo, y el que baja a otro sigue activo.
ok((await err(() => as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'superadmin',false)`, [U.admin])))?.includes('INVALID_INPUT'), 'un superadmin no se desactiva a sí mismo');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'support',true)`, [U.admin])))?.includes('INVALID_INPUT'), 'ni se baja de rol a sí mismo');
await as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'superadmin',true)`, [U.admin]);
ok((await covSupers()) === 2, 'guardarse a sí mismo sin cambios no rompe nada');
await as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'superadmin',false)`, [adminTwo]);
ok((await covSupers()) === 1, 'un superadmin puede desactivar a otro');
ok((await err(() => as(adminTwo, 'aal2', `select public.admin_set_platform_staff($1,'superadmin',false)`, [U.admin])))?.includes('FORBIDDEN'), 'el desactivado ya no puede bajar al que queda');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'readonly',true)`, [U.admin])))?.includes('INVALID_INPUT') && (await covSupers()) === 1,
  'el último superadmin no puede dejar la plataforma sin superadmin');
await as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'superadmin',true)`, [adminTwo]);
await as(adminTwo, 'aal2', `select public.admin_set_platform_staff($1,'finance',true)`, [U.admin]);
ok((await covSupers()) === 1 && (await err(() => as(U.admin, 'aal2', `select public.admin_set_platform_staff($1,'readonly',true)`, [adminTwo])))?.includes('FORBIDDEN'),
  'bajado de rol, tampoco puede sacar al que queda');
await as(adminTwo, 'aal2', `select public.admin_set_platform_staff($1,'superadmin',true)`, [U.admin]);
ok((await covSupers()) === 2, 'el equipo queda como estaba');

// admin_list_platform_staff: solo superadmin; trae a todo el equipo (activos y no) y deja rastro.
ok((await err(() => as(sopUser, 'aal2', `select public.admin_list_platform_staff()`)))?.includes('FORBIDDEN'), 'soporte no lista al equipo');
ok((await err(() => as(U.admin, 'aal1', `select public.admin_list_platform_staff()`)))?.includes('MFA_REQUIRED'), 'listar al equipo pide MFA');
const covListAudits = async () => (await db.query(`select count(*)::int n from public.audit_logs where action='admin.platform_staff_list'`)).rows[0].n;
const covListAuditsBefore = await covListAudits();
const covTeam = (await as(U.admin, 'aal2', `select public.admin_list_platform_staff() t`)).rows[0].t;
const covTeamSql = (await db.query(`select user_id, role, active from public.platform_staff order by user_id`)).rows;
ok(JSON.stringify(covTeam.map((row) => ({ user_id: row.user_id, role: row.role, active: row.active })).sort((a, b) => a.user_id.localeCompare(b.user_id))) === JSON.stringify(covTeamSql)
  && covTeam.some((row) => row.user_id === covStaff && row.active === false), 'la lista del equipo trae a todos, también a los desactivados');
ok(covTeam.every((row) => JSON.stringify(Object.keys(row).sort()) === JSON.stringify(['active', 'created_at', 'display_name', 'role', 'user_id']))
  && covTeam.find((row) => row.user_id === U.admin).display_name === 'Nombre', 'cada fila trae el nombre y ningún dato de contacto');
ok((await covListAudits()) === covListAuditsBefore + 1, 'listar al equipo queda auditado');

// admin_list_access_grants: superadmin y soporte ven los accesos de emergencia vigentes, no los cerrados ni vencidos.
ok((await err(() => as(finUser, 'aal2', `select public.admin_list_access_grants()`)))?.includes('FORBIDDEN'), 'finanzas no ve los accesos de emergencia');
ok((await err(() => as(sopUser, 'aal1', `select public.admin_list_access_grants()`)))?.includes('MFA_REQUIRED'), 'ver los accesos pide MFA');
const covGrantsBefore = (await as(sopUser, 'aal2', `select public.admin_list_access_grants() g`)).rows[0].g;
ok(covGrantsBefore.every((g) => g.id !== grantId && g.id !== expiredGrant), 'los accesos cerrados o vencidos no aparecen');
const covGrant = (await as(U.admin, 'aal2', `select public.admin_open_access_grant($1,$2,'contact','${ENC("escenario de cobertura del listado")}',10) g`, [gA, U.athlete])).rows[0].g;
const covGrants = (await as(sopUser, 'aal2', `select public.admin_list_access_grants() g`)).rows[0].g;
const covGrantRow = covGrants.find((g) => g.id === covGrant);
ok(covGrants.length === covGrantsBefore.length + 1 && covGrantRow?.gym_id === gA && covGrantRow.target_user_id === U.athlete && covGrantRow.data_scope === 'contact'
  && covGrantRow.staff_name === 'Nombre' && covGrantRow.closed_at === null && typeof covGrantRow.gym_name === 'string',
  'un acceso abierto aparece con su gimnasio, alcance y quién lo abrió: ' + JSON.stringify(covGrantRow));
ok(JSON.stringify(Object.keys(covGrantRow ?? {}).sort()) === JSON.stringify(['closed_at', 'data_scope', 'expires_at', 'gym_id', 'gym_name', 'id', 'mine', 'reason', 'staff_name', 'starts_at', 'target_user_id']),
  'el listado de accesos no trae claves de más');
ok(covGrantRow?.mine === false, 'un acceso que abrió otra persona no figura como propio');
const covOwnRow = (await as(U.admin, 'aal2', `select public.admin_list_access_grants() g`)).rows[0].g.find((g) => g.id === covGrant);
ok(covOwnRow?.mine === true, 'quien abrió el acceso lo ve como propio');
await as(U.admin, 'aal2', `select public.admin_close_access_grant($1)`, [covGrant]);
ok((await as(U.admin, 'aal2', `select public.admin_list_access_grants() g`)).rows[0].g.every((g) => g.id !== covGrant), 'cerrado, deja de aparecer');

// Fase 2 · Códigos de promoción, fin de la prueba, "Elegí tu plan" y solo lectura por exceso (20261122000001)
const pfOwner = '00000000-0000-0000-0000-0000000000b1';
const pfOther = '00000000-0000-0000-0000-0000000000b2';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'pf1@x.com',now()),($2,'pf2@x.com',now())`, [pfOwner, pfOther]);
for (const u of [pfOwner, pfOther]) await as(u, 'aal1', `select public.upsert_my_profile('Nombre', true, 't1', 'p1')`);
const pfGym = (await as(pfOwner, 'aal2', `select public.create_gym('Gym Promo','gym-promo','Central') id`)).rows[0].id;
const pfGym2 = (await as(pfOther, 'aal2', `select public.create_gym('Gym Promo 2','gym-promo-2','Central') id`)).rows[0].id;
const pfSub = async (g = pfGym) => (await db.query(`select s.*, s.trial_ends_on = private.gym_today(s.gym_id) + 30 as trial30,
  s.over_limit_since = private.gym_today(s.gym_id) as over_today from public.gym_saas_subscriptions s where gym_id=$1`, [g])).rows[0];

const pfMax = (await as(finUser, 'aal2', `select public.admin_create_promo_code('pf-max30','free_days','max',30,null,null,null,1,'${ENC("piloto")}') r`)).rows[0].r.id;
await as(U.admin, 'aal2', `select public.admin_create_promo_code('PF-20OFF','percent_off',null,null,20,3,null,null,null)`);
ok(!!pfMax, 'finanzas crea un código de días gratis');
ok((await err(() => as(sopUser, 'aal2', `select public.admin_create_promo_code('PF-SOP','percent_off',null,null,10,1,null,null,null)`)))?.includes('FORBIDDEN'), 'soporte no crea códigos');
ok((await err(() => as(U.admin, 'aal2', `select public.admin_create_promo_code('PF-MAX30','percent_off',null,null,10,1,null,null,null)`)))?.includes('ALREADY_EXISTS'), 'no repite un código');
ok((await as(pfOwner, 'aal1', `select count(*)::int n from public.promo_codes`)).rows[0].n === 0, 'la app no lee los códigos');
const pfAnon = (await db.query(`select bool_or(has_function_privilege('anon', p.oid, 'EXECUTE')) x from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('check_promo_code','redeem_promo_code','choose_saas_plan','admin_create_promo_code','admin_signup_funnel')`)).rows[0].x;
ok(pfAnon === false, 'anon no ejecuta las funciones nuevas');

const pfCheck = (await as(pfOwner, 'aal1', `select public.check_promo_code(' pf-max30 ') r`)).rows[0].r;
ok(pfCheck.valid === true && pfCheck.kind === 'free_days' && pfCheck.plan_name === 'Max' && pfCheck.free_days === 30, 'check describe un código válido');
ok((await as(pfOwner, 'aal1', `select public.check_promo_code('NO-HAY') r`)).rows[0].r.reason === 'not_found', 'check de un código inexistente');

ok((await err(() => as(pfOther, 'aal2', `select public.redeem_promo_code($1,'PF-MAX30')`, [pfGym])))?.includes('FORBIDDEN'), 'otro dueño no canjea en tu gimnasio');
ok((await as(pfOwner, 'aal2', `select public.redeem_promo_code($1,'NO-HAY') r`, [pfGym])).rows[0].r.error === 'PROMO_INVALID', 'canje de un código inexistente');
const pfRedeem = (await as(pfOwner, 'aal2', `select public.redeem_promo_code($1,'pf-max30') r`, [pfGym])).rows[0].r;
let pfS = await pfSub();
ok(pfRedeem.kind === 'free_days' && pfS.plan_code === 'max' && pfS.status === 'trialing' && pfS.trial30 === true, 'días gratis: queda en prueba del plan Max');
ok((await as(pfOwner, 'aal2', `select public.redeem_promo_code($1,'PF-MAX30') r`, [pfGym])).rows[0].r.error === 'PROMO_ALREADY_USED', 'no se usa dos veces en el mismo gimnasio');
ok((await as(pfOther, 'aal2', `select public.redeem_promo_code($1,'PF-MAX30') r`, [pfGym2])).rows[0].r.error === 'PROMO_EXHAUSTED', 'con el cupo lleno no entra');
// Cada intento fallido queda contado (son transacciones reales): al 11.º en la hora, RATE_LIMITED.
for (let i = 0; i < 9; i++) await as(pfOther, 'aal2', `select public.redeem_promo_code($1,'ADIVINO-' || $2)`, [pfGym2, i]);
ok((await err(() => as(pfOther, 'aal2', `select public.redeem_promo_code($1,'PF-20OFF')`, [pfGym2])))?.includes('RATE_LIMITED'), 'adivinar códigos choca contra el tope de 10/h');
await db.query(`update public.promo_codes set expires_on = current_date - 1 where code='PF-20OFF'`);
ok((await as(pfOwner, 'aal2', `select public.redeem_promo_code($1,'PF-20OFF') r`, [pfGym])).rows[0].r.error === 'PROMO_EXPIRED', 'un código vencido no entra');
await db.query(`update public.promo_codes set expires_on = null where code='PF-20OFF'`);
const pfDisc = (await as(pfOwner, 'aal2', `select public.redeem_promo_code($1,'PF-20OFF') r`, [pfGym])).rows[0].r;
ok(pfDisc.discount_percent === 20 && !!pfDisc.discount_until, 'descuento: 20 % por 3 meses');

const pfInvSql = `select public.admin_issue_saas_invoice($1, current_date, current_date + 30, current_date + 10) r`;
ok((await err(() => as(finUser, 'aal2', pfInvSql, [pfGym])))?.includes('PLAN_CHANGED_IN_PERIOD'), 'en prueba la factura sin monto pide escribirlo');
// Para medir el descuento, por un rato es un Max pago (la tarea de abajo necesita la prueba de vuelta).
await db.query(`update public.gym_saas_subscriptions set status = 'active' where gym_id=$1`, [pfGym]);
const pfInv = (await as(finUser, 'aal2', pfInvSql, [pfGym])).rows[0].r.invoice_id;
const pfAmounts = (await db.query(`select i.amount = round(p.monthly_price * 0.8, 2) ok from public.saas_invoices i join public.saas_plans p on p.code = 'max' where i.id=$1`, [pfInv])).rows[0].ok;
ok(pfAmounts === true, 'la factura por defecto descuenta el 20 %');
const pfDay = (await db.query(`select private.gym_today($1)::text d`, [pfGym])).rows[0].d;
const pfAfter = (await as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1, ($2::date + interval '3 months')::date,
  ($2::date + interval '4 months')::date, $2::date + 100) r`, [pfGym, pfDay])).rows[0].r.invoice_id;
ok((await db.query(`select i.amount = p.monthly_price ok from public.saas_invoices i join public.saas_plans p on p.code = 'max' where i.id=$1`, [pfAfter])).rows[0].ok === true,
  '3 meses de descuento: la factura del aniversario ya va a precio de lista');
// Auditoría 4 (menor): un código nuevo pisa las fechas del anterior, así que un período de antes del descuento vigente
// no sale solo (una factura atrasada perdía el descuento del código viejo). El plan viene de antes: frena el descuento.
await db.query(`update public.gym_saas_subscriptions set current_period_start = current_date - 60 where gym_id=$1`, [pfGym]);
ok((await err(() => as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1, current_date - 40, current_date - 10, current_date + 5)`, [pfGym])))?.includes('PLAN_CHANGED_IN_PERIOD'),
  'un período anterior al descuento vigente pide el monto a mano');
await db.query(`update public.gym_saas_subscriptions set current_period_start = current_date where gym_id=$1`, [pfGym]);
await db.query(`update public.gym_saas_subscriptions set status = 'trialing' where gym_id=$1`, [pfGym]);

// Tarea diaria: prueba vencida → Gratis; exceso → aviso y, a los 7 días, solo lectura.
await db.query(`update public.gym_saas_subscriptions set trial_ends_on = current_date - 1 where gym_id=$1`, [pfGym]);
await db.query(`select private.job_saas_lifecycle()`);
pfS = await pfSub();
ok(pfS.plan_code === 'free' && pfS.status === 'active', 'la prueba vencida pasa al plan Gratis');
ok(pfS.trial_ends_on === null, 'y no queda la fecha de la prueba (la Admin mostraba "Prueba hasta" en un gimnasio Gratis)');
ok((await db.query(`select count(*)::int n from public.notifications where gym_id=$1 and template='trial_ended.v1'`, [pfGym])).rows[0].n === 1, 'avisa el fin de la prueba');

const pfPlan = (await db.query(`insert into public.gym_plans(gym_id,name,period_unit,period_count) values ($1,'Mensual','month',1) returning id`, [pfGym])).rows[0].id;
await db.query(`insert into public.gym_members (gym_id, display_name, source) select $1, 'Socio ' || i, 'manual' from generate_series(1, 11) i`, [pfGym]);
await db.query(`insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
  select $1, m.id, $2, current_date, current_date from public.gym_members m where m.gym_id = $1`, [pfGym, pfPlan]);
await db.query(`select private.job_saas_lifecycle()`);
ok((await pfSub()).over_today === true, 'la tarea marca el exceso');
const pfNotice = (await db.query(`select payload from public.notifications where gym_id=$1 and template='plan_over_limit.v1'`, [pfGym])).rows[0]?.payload;
ok(pfNotice?.active_members === 11 && pfNotice.max_active_members === 10 && /^\d\d\/\d\d$/.test(pfNotice.read_only_on), 'el aviso de exceso trae la fecha de la solo lectura');
ok((await as(pfOwner, 'aal2', `select public.my_gym_access($1) a`, [pfGym])).rows[0].a.writable === true, 'durante el aviso se sigue cargando');

await db.query(`update public.gym_saas_subscriptions set over_limit_since = current_date - 7 where gym_id=$1`, [pfGym]);
const pfAccess = (await as(pfOwner, 'aal2', `select public.my_gym_access($1) a`, [pfGym])).rows[0].a;
ok(pfAccess.write_block === 'over_limit' && pfAccess.writable === false && pfAccess.max_active_members === 10, 'a los 7 días queda en solo lectura');
ok((await err(() => as(pfOwner, 'aal2', `select public.create_gym_member($1,'X','v1:k:n:c:t',$2,'1234')`, [pfGym, H('e')])))?.includes('GYM_OVER_LIMIT'), 'en solo lectura no hay altas');
// Auditoría 4 (A3): en solo lectura se puede sacar gente del equipo (baja el uso); cambiar un rol, no.
const pfRec = '00000000-0000-0000-0000-000000005001';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'g5-pf@x.com',now())`, [pfRec]);
const pfRecRow = (await db.query(`insert into public.gym_staff(gym_id,user_id,role) values ($1,$2,'reception') returning id`, [pfGym, pfRec])).rows[0].id;
ok((await err(() => as(pfOwner, 'aal2', `select public.change_staff_role($1,$2,'trainer')`, [pfGym, pfRecRow])))?.includes('GYM_OVER_LIMIT'), 'en solo lectura no se cambian roles');
await as(pfOwner, 'aal2', `select public.revoke_staff($1,$2)`, [pfGym, pfRecRow]);
ok((await db.query(`select status from public.gym_staff where id=$1`, [pfRecRow])).rows[0].status === 'revoked', 'en solo lectura se puede sacar a alguien del equipo');
const pfMs = (await db.query(`select id from public.memberships where gym_id=$1 and status='active' limit 1`, [pfGym])).rows[0].id;
await as(pfOwner, 'aal2', `select public.cancel_membership($1,$2,current_date,'${ENC("baja para bajar al límite")}')`, [pfGym, pfMs]);
ok((await as(pfOwner, 'aal2', `select public.my_gym_access($1) a`, [pfGym])).rows[0].a.write_block === null, 'dar de baja un plan lo destraba al instante');

// "Elegí tu plan"
await db.query(`update public.memberships set status='active', ended_at=null, cancel_effective_date=null where id=$1`, [pfMs]);
ok((await err(() => as(pfOwner, 'aal2', `select public.choose_saas_plan($1,'inventado')`, [pfGym])))?.includes('NOT_FOUND'), 'plan inexistente');
const pfChoose = (await as(pfOwner, 'aal2', `select public.choose_saas_plan($1,'estandar') r`, [pfGym])).rows[0].r;
pfS = await pfSub();
ok(pfChoose.plan_code === 'estandar' && pfS.status === 'active' && pfS.over_limit_since === null && pfS.trial_ends_on === null, 'elige un plan que le alcanza');
ok((await err(() => as(pfOwner, 'aal2', `select public.choose_saas_plan($1,'free')`, [pfGym])))?.includes('PLAN_TOO_SMALL'), 'no elige un plan chico');
ok((await err(() => as(pfOther, 'aal2', `select public.choose_saas_plan($1,'max')`, [pfGym])))?.includes('FORBIDDEN'), 'otro dueño no elige tu plan');
// Auditoría 4 (hallazgo del 21/11): con deuda, reelegir el mismo plan no arranca el período; cambiar de plan sí.
const pfPeriod = async () => (await db.query(`select status, current_period_start = current_date - 20 as old, current_period_start = current_date as today
  from public.gym_saas_subscriptions where gym_id=$1`, [pfGym])).rows[0];
await db.query(`update public.gym_saas_subscriptions set status='past_due', current_period_start = current_date - 20 where gym_id=$1`, [pfGym]);
await as(pfOwner, 'aal2', `select public.choose_saas_plan($1,'estandar')`, [pfGym]);
ok((await pfPeriod()).status === 'past_due' && (await pfPeriod()).old === true, 'con deuda, reelegir el mismo plan no arranca el período');
await as(pfOwner, 'aal2', `select public.choose_saas_plan($1,'plus')`, [pfGym]);
ok((await pfPeriod()).status === 'past_due' && (await pfPeriod()).today === true, 'con deuda, cambiar de plan sí lo arranca (y la deuda sigue)');
await db.query(`update public.gym_saas_subscriptions set plan_code='estandar', status='active' where gym_id=$1`, [pfGym]);

// Un solo gimnasio Free por dueño, también al volver a Free o con una prueba en curso.
await as(pfOwner, 'aal2', `select public.create_gym('Gym Promo B','gym-promo-b','Central')`);
ok((await err(() => as(pfOwner, 'aal2', `select public.choose_saas_plan($1,'free')`, [pfGym])))?.includes('FREE_PLAN_ALREADY_USED'), 'no vuelve a Free con otro gimnasio en Free');
await db.query(`update public.gym_saas_subscriptions set plan_code='max', status='trialing', trial_ends_on=current_date + 5 where gym_id=$1`, [pfGym2]);
ok((await err(() => as(pfOther, 'aal2', `select public.create_gym('Gym Promo 2B','gym-promo-2b','Central')`)))?.includes('FREE_PLAN_ALREADY_USED'), 'con una prueba en curso no crea otro gimnasio en Free');
await as(finUser, 'aal2', `select public.admin_change_gym_plan($1,'plus','${ENC("acordó pagar el plan")}')`, [pfGym2]);
pfS = await pfSub(pfGym2);
ok(pfS.plan_code === 'plus' && pfS.status === 'active' && pfS.trial_ends_on === null, 'el plan que pone la Admin termina la prueba');

// Admin: prueba, ficha, códigos y embudo.
ok((await err(() => as(sopUser, 'aal2', `select public.admin_extend_trial($1, current_date + 5, '${ENC("extiende la prueba")}')`, [pfGym])))?.includes('NOT_IN_TRIAL'), 'no extiende la prueba de un gimnasio fuera de prueba');
const pfDetail = (await as(sopUser, 'aal2', `select public.admin_gym_detail($1) d`, [pfGym])).rows[0].d;
ok(pfDetail.promos.length === 2 && pfDetail.discount_percent === 20 && pfDetail.write_block === null, 'la ficha muestra códigos, descuento y bloqueo');
const pfList = (await as(sopUser, 'aal2', `select public.admin_list_promo_codes() l`)).rows[0].l;
ok(pfList.find((c) => c.code === 'PF-MAX30')?.redemptions === 1, 'la lista de códigos cuenta los usos');
ok((await as(sopUser, 'aal2', `select public.admin_promo_redemptions($1) r`, [pfMax])).rows[0].r[0]?.gym_id === pfGym, 'los canjes traen el gimnasio');
const pfFunnel = (await as(sopUser, 'aal2', `select public.admin_signup_funnel(30) f`)).rows[0].f;
ok(pfFunnel.created >= 2 && pfFunnel.with_promo >= 1 && pfFunnel.recent.some((r) => r.gym_id === pfGym && r.step === 'pago' && r.promo_code === 'PF-MAX30'), 'el embudo cuenta altas, pasos y códigos');
const pfOverview = (await as(U.admin, 'aal2', `select public.admin_overview() o`)).rows[0].o;
ok(['gyms_trialing', 'gyms_read_only_over_limit', 'gyms_in_over_limit_grace'].every((k) => typeof pfOverview[k] === 'number'), 'el tablero trae prueba y exceso');

// Cortesía (20261130000001): el superadmin regala el plan más completo hasta una fecha, sin motivo.
// Va al final: saca a un gimnasio del ingreso mensual y los escenarios de arriba lo comparan contra la suma simple.
const ctSql = `select public.admin_set_gym_courtesy($1, current_date + 30) r`;
ok((await err(() => as(finUser, 'aal2', ctSql, [pfGym])))?.includes('FORBIDDEN'), 'finanzas no da cortesías');
ok((await err(() => as(U.admin, 'aal1', ctSql, [pfGym])))?.includes('MFA_REQUIRED'), 'la cortesía pide el segundo factor');
await db.query(`update public.gym_saas_subscriptions set status='trialing', trial_ends_on=current_date + 5 where gym_id=$1`, [pfGym2]);
ok((await err(() => as(U.admin, 'aal2', ctSql, [pfGym2])))?.includes('GYM_IN_TRIAL'), 'a un gimnasio en prueba no se le da cortesía');
const ctBefore = (await as(U.admin, 'aal2', `select public.admin_overview() o`)).rows[0].o;
const ctGrant = (await as(U.admin, 'aal2', ctSql, [pfGym])).rows[0].r;
ok(ctGrant.plan_name === 'Max' && !!ctGrant.courtesy_until && ctGrant.open_invoices >= 1, 'el superadmin da la cortesía y se entera de las facturas que la pisan: ' + JSON.stringify(ctGrant));
const ctAudit = (await db.query(`select reason, actor_kind, metadata from public.audit_logs where action='admin.gym_courtesy' and gym_id=$1`, [pfGym])).rows;
ok(ctAudit.length === 1 && ctAudit[0].reason === null && ctAudit[0].actor_kind === 'platform' && ctAudit[0].metadata.plan === 'max'
  && ctAudit[0].metadata.base_plan === 'estandar', 'la cortesía queda auditada sin motivo');
ok((await db.query(`select count(*)::int n from public.notifications where gym_id=$1 and template='courtesy_granted.v1'`, [pfGym])).rows[0].n === 1, 'la cortesía le avisa al dueño');
const ctPlan = (await as(pfOwner, 'aal2', `select public.my_gym_plan($1) p`, [pfGym])).rows[0].p;
ok(ctPlan.plan_code === 'max' && ctPlan.limits.members.max === null && ctPlan.features.multi_branch.enabled === true, 'en cortesía my_gym_plan devuelve el plan efectivo');
const ctAccess = (await as(pfOwner, 'aal2', `select public.my_gym_access($1) a`, [pfGym])).rows[0].a;
ok(ctAccess.plan_name === 'Max' && ctAccess.max_active_members === null && !!ctAccess.courtesy_until && ctAccess.base_max_active_members === 100,
  'my_gym_access suma la cortesía y el plan propio');
const ctAfter = (await as(U.admin, 'aal2', `select public.admin_overview() o`)).rows[0].o;
const ctDrop = (await db.query(`select ($1::numeric - $2::numeric) = (select case when s.discount_percent is not null and s.discount_until >= current_date
      then round(coalesce(s.price_override, p.monthly_price) * (100 - s.discount_percent) / 100.0, 2) else coalesce(s.price_override, p.monthly_price) end
    from public.gym_saas_subscriptions s join public.saas_plans p on p.code = s.plan_code where s.gym_id = $3) same`, [ctBefore.mrr, ctAfter.mrr, pfGym])).rows[0].same;
ok(ctDrop === true && ctAfter.gyms_in_courtesy === 1 && JSON.stringify(ctAfter.gyms_by_plan) === JSON.stringify(ctBefore.gyms_by_plan),
  'en cortesía no suma al ingreso mensual, el tablero la cuenta y gimnasios por plan no cambia');
const ctInvSql = `select public.admin_issue_saas_invoice($1, current_date + 1, current_date + 20, current_date + 10`;
ok((await err(() => as(finUser, 'aal2', ctInvSql + `)`, [pfGym])))?.includes('GYM_IN_COURTESY'), 'una factura que toca la cortesía no se emite sin monto');
ok(!!(await as(finUser, 'aal2', ctInvSql + `, 0, true) r`, [pfGym])).rows[0].r.invoice_id, 'con monto manual y cruce confirmado sí se emite');
ok((await as(pfOwner, 'aal2', `select public.redeem_promo_code($1,'PF-20OFF') r`, [pfGym])).rows[0].r.error === 'PROMO_ALREADY_ACTIVE', 'en cortesía no se canjean códigos');
ok((await as(U.admin, 'aal2', `select public.admin_set_gym_courtesy($1, null) r`, [pfGym])).rows[0].r.courtesy_until === null
  && (await as(pfOwner, 'aal2', `select public.my_gym_plan($1) p`, [pfGym])).rows[0].p.plan_code === 'estandar', 'al quitarla vuelve en el acto a su plan');

// Cerrar un gimnasio: deja de sumar al ingreso mensual y libera el lugar Gratis del dueño (auditoría 3, #15).
const clOwner = '00000000-0000-0000-0000-0000000000b9';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'cierre@x.com',now())`, [clOwner]);
await as(clOwner, 'aal1', `select public.upsert_my_profile('Nombre', true, 't1', 'p1')`);
const clGym = (await as(clOwner, 'aal2', `select public.create_gym('Gym Cierre','gym-cierre','Central') id`)).rows[0].id;
await db.query(`update public.gym_saas_subscriptions set plan_code = 'max' where gym_id=$1`, [clGym]);
const clMrr = async () => (await as(U.admin, 'aal2', `select public.admin_overview() o`)).rows[0].o.mrr;
const clBefore = await clMrr();
const clMax = async () => (await as(U.admin, 'aal2', `select public.admin_overview() o`)).rows[0].o.gyms_by_plan.max ?? 0;
const clMaxBefore = await clMax();
await db.query(`insert into public.notification_deliveries (gym_id, user_id, channel, template, dedupe_key) values ($1, $2, 'email', 'test.v1', 'cierre:en-cola')`, [clGym, clOwner]);
await db.query(`insert into public.notification_deliveries (gym_id, user_id, channel, template, dedupe_key) values ($1, $2, 'email', 'support_access.v1', 'cierre:soporte')`, [clGym, clOwner]);
await as(U.admin, 'aal2', `select public.admin_set_gym_status($1,'closed','${ENC("el gimnasio cerró")}')`, [clGym]);
ok((await db.query(`select $1::numeric - $2::numeric = (select monthly_price from public.saas_plans where code = 'max') x`,
  [clBefore, await clMrr()])).rows[0].x === true, 'cerrar un Max baja el ingreso mensual justo su precio');
ok((await clMax()) === clMaxBefore - 1, 'y deja de contarse en "Gimnasios por plan"');
const clQueue = (await db.query(`select template, status from public.notification_deliveries where gym_id=$1 and channel='email' and template <> 'support_access.v1' order by created_at`, [clGym])).rows;
ok(clQueue.length === 2 && clQueue[0].status === 'skipped' && clQueue[1].template === 'gym_status_changed.v1' && clQueue[1].status === 'pending',
  'cerrar saltea los avisos que el gimnasio tenía en cola y manda el del cierre: ' + JSON.stringify(clQueue));
// Ronda 2: el aviso al dueño de que soporte entró a sus datos no depende de que el gimnasio siga abierto.
ok((await db.query(`select status from public.notification_deliveries where dedupe_key='cierre:soporte'`)).rows[0].status === 'pending',
  'cerrar no saltea el aviso al dueño de que soporte entró a sus datos');
await db.query(`update public.gym_saas_subscriptions set plan_code = 'free' where gym_id=$1`, [clGym]);
ok(!!(await as(clOwner, 'aal2', `select public.create_gym('Gym Vuelve','gym-vuelve','Central') id`)).rows[0].id,
  'con su gimnasio Gratis cerrado, el dueño empieza otro');
// Auditoría 4 (hallazgo del 21/11): reabrir el cerrado dejaría al dueño con dos gimnasios Gratis.
const clReopen = (to) => err(() => as(U.admin, 'aal2', `select public.admin_set_gym_status($1,$2,'${ENC("el gimnasio vuelve")}')`, [clGym, to]));
ok((await clReopen('active'))?.includes('FREE_PLAN_ALREADY_USED') && (await clReopen('suspended'))?.includes('FREE_PLAN_ALREADY_USED'),
  'un cerrado en Gratis no se reabre si el dueño ya usa su lugar Gratis en otro gimnasio');
await db.query(`update public.gym_saas_subscriptions set plan_code = 'estandar' where gym_id=$1`, [clGym]);
ok((await clReopen(null))?.includes('INVALID_INPUT'), 'un estado vacío da INVALID_INPUT y no un error crudo de la base');
ok((await clReopen('active')) === null && (await db.query(`select status from public.gyms where id=$1`, [clGym])).rows[0].status === 'active',
  'con un plan pago se reabre igual');
// Auditoría 3 #7 · Un dueño sacado (o bajado de rol) no vuelve con la invitación que dejó pendiente.
const dsX = '00000000-0000-0000-0000-000000000701', dsY = '00000000-0000-0000-0000-000000000702',
  dsX2 = '00000000-0000-0000-0000-000000000703', dsW = '00000000-0000-0000-0000-000000000704';
for (const [id, email] of [[dsX, 'ds-x@x.com'], [dsY, 'ds-y@x.com'], [dsX2, 'ds-x2@x.com'], [dsW, 'ds-w@x.com']]) {
  await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())`, [id, email]);
  await as(id, 'aal1', `select public.upsert_my_profile('P',true,'t1','p1')`);
}
const dsGym = (await as(dsX, 'aal2', `select public.create_gym('Dueño sacado','ds-gym','Central') g`)).rows[0].g;
await db.query(`update public.gym_saas_subscriptions set plan_code='estandar' where gym_id=$1`, [dsGym]);
await db.query(`insert into public.gym_staff (gym_id,user_id,role) values ($1,$2,'owner')`, [dsGym, dsY]);
const dsInvite = `select public.invite_staff($1,$2,'d•••@x.com',$3) t`;
const dsTokX = (await as(dsX, 'aal2', dsInvite, [dsGym, sha256('ds-x2@x.com'), 'owner'])).rows[0].t;
const dsTokY = (await as(dsY, 'aal2', dsInvite, [dsGym, sha256('ds-w@x.com'), 'trainer'])).rows[0].t;
const dsXRow = (await db.query(`select id from public.gym_staff where gym_id=$1 and user_id=$2`, [dsGym, dsX])).rows[0].id;
await as(dsY, 'aal2', `select public.change_staff_role($1,$2,'trainer')`, [dsGym, dsXRow]);
ok((await err(() => as(dsX2, 'aal1', `select public.accept_staff_invite($1)`, [dsTokX])))?.includes('TOKEN_INVALID'), 'la invitación de un dueño bajado de rol no sirve');
// Revisión 21/11 (20261209050002): además queda anulada, así no ocupa un lugar del equipo hasta que venza.
const dsPending = async (by) => (await db.query(`select count(*)::int n from public.gym_staff_invites
  where gym_id=$1 and created_by=$2 and accepted_at is null and revoked_at is null`, [dsGym, by])).rows[0].n;
ok((await dsPending(dsX)) === 0 && (await dsPending(dsY)) === 1, 'bajar de rol a un dueño anula sus invitaciones pendientes y no las de otros');
await as(dsY, 'aal2', `select public.revoke_staff($1,$2)`, [dsGym, dsXRow]);
ok((await err(() => as(dsX2, 'aal1', `select public.accept_staff_invite($1)`, [dsTokX])))?.includes('TOKEN_INVALID'), 'la invitación de un dueño sacado no sirve');
ok(!!(await as(dsW, 'aal1', `select public.accept_staff_invite($1) r`, [dsTokY])).rows[0].r.gym_id, 'la invitación del dueño que sigue anda');
await db.query(`insert into public.gym_staff (gym_id,user_id,role) values ($1,$2,'owner')`, [dsGym, dsX2]);
await as(dsX2, 'aal2', dsInvite, [dsGym, sha256('ds-z@x.com'), 'reception']);
await as(dsY, 'aal2', `select public.revoke_staff($1,(select id from public.gym_staff where gym_id=$1 and user_id=$2))`, [dsGym, dsX2]);
ok((await dsPending(dsX2)) === 0, 'sacar a un dueño anula sus invitaciones pendientes');
// Auditoría 3 #12 (20261208000008): suspender un gimnasio frena su cadena, sus links personales y los pases que salen de él.
const cs = { holder: '00000000-0000-0000-0000-0000000c4a01', ownS: '00000000-0000-0000-0000-0000000c4a02',
  ownO: '00000000-0000-0000-0000-0000000c4a03', socio: '00000000-0000-0000-0000-0000000c4a04', nuevo: '00000000-0000-0000-0000-0000000c4a05' };
for (const [k, id] of Object.entries(cs)) {
  await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())`, [id, 'cs-' + k + '@x.com']);
  await as(id, 'aal1', `select public.upsert_my_profile('Nombre', true, 't1', 'p1')`);
}
const csGym = async (u, name, slug) => (await as(u, 'aal2', `select public.create_gym($1,$2,'Central') id`, [name, slug])).rows[0].id;
const csH = await csGym(cs.holder, 'Cad Casa', 'cad-casa');
const csS = await csGym(cs.ownS, 'Cad Sede', 'cad-sede');
const csO = await csGym(cs.ownO, 'Cad Otro', 'cad-otro');
for (const [g, plan] of [[csH, 'max'], [csS, 'estandar'], [csO, 'plus']])
  await db.query(`update public.gym_saas_subscriptions set plan_code=$2 where gym_id=$1`, [g, plan]);
await db.query(`insert into public.gym_staff (gym_id, user_id, role) values ($1,$2,'owner')`, [csS, cs.holder]);
const csChain = (await as(cs.holder, 'aal2', `select public.create_chain($1,'Cadena Tap') id`, [csH])).rows[0].id;
await as(cs.holder, 'aal2', `select public.add_own_gym_to_chain($1,$2)`, [csChain, csS]);
const csInv = (await as(cs.holder, 'aal2', `select public.invite_gym_to_chain($1,'cad-otro') r`, [csChain])).rows[0].r.invite_id;
const csMember = (await db.query(`insert into public.gym_members (gym_id, display_name, source, user_id) values ($1,'Socio App','manual',$2) returning id`, [csS, cs.socio])).rows[0].id;
const csUnlinked = (await db.query(`insert into public.gym_members (gym_id, display_name, source) values ($1,'Sin cuenta','manual') returning id`, [csS])).rows[0].id;
const csTr = (await as(cs.holder, 'aal2', `select public.request_member_transfer($1,$2,$3,false) r`, [csS, csMember, csH])).rows[0].r.transfer_id;
const csTok = (await as(cs.holder, 'aal2', `select public.create_member_invite($1,$2) t`, [csS, csUnlinked])).rows[0].t;
const csStatus = (g, s) => db.query(`update public.gyms set status=$2 where id=$1`, [g, s]);
// Revisión 21/11 (20261209050003): una invitación al equipo vigente tampoco suma gente a un gimnasio frenado.
const csStaffTok = (await as(cs.ownS, 'aal2', `select public.invite_staff($1,$2,'c•••@x.com','trainer') t`, [csS, sha256('cs-nuevo@x.com')])).rows[0].t;
const csChainTok = (await as(cs.holder, 'aal2', `select public.invite_chain_staff($1,$2,'c•••@x.com','supervisor',true,null) t`, [csChain, sha256('cs-nuevo@x.com')])).rows[0].t;

await csStatus(csH, 'suspended');
ok((await err(() => as(cs.nuevo, 'aal1', `select public.accept_chain_staff_invite($1)`, [csChainTok])))?.includes('GYM_NOT_WRITABLE'),
  'con el gimnasio del titular suspendido, la invitación a la cadena no se acepta');
ok((await as(cs.holder, 'aal2', `select public.get_chain($1) c`, [csChain])).rows[0].c.writable === false,
  'con el gimnasio del titular suspendido, la cadena queda en solo lectura aunque tenga Max');
ok((await err(() => as(cs.holder, 'aal2', `select public.rename_chain($1,'Otro nombre')`, [csChain])))?.includes('CHAIN_NOT_IN_PLAN'), 'no se renombra');
ok((await err(() => as(cs.ownO, 'aal2', `select public.resolve_chain_gym_invite($1,true,'members_money')`, [csInv])))?.includes('CHAIN_NOT_IN_PLAN'),
  'ni otro gimnasio acepta compartirle sus cobros');
await csStatus(csH, 'active');
await csStatus(csS, 'suspended');
ok((await err(() => as(cs.socio, 'aal1', `select public.resolve_member_transfer($1,true)`, [csTr])))?.includes('GYM_NOT_WRITABLE')
  && (await db.query(`select status from public.gym_members where id=$1`, [csMember])).rows[0].status === 'active',
  'con el gimnasio de origen suspendido, el pase no se acepta y la ficha no se archiva');
ok((await err(() => as(cs.nuevo, 'aal1', `select public.accept_member_invite($1)`, [csTok])))?.includes('GYM_NOT_WRITABLE'),
  'el link personal de un gimnasio suspendido no vincula la cuenta');
ok((await err(() => as(cs.nuevo, 'aal1', `select public.accept_staff_invite($1)`, [csStaffTok])))?.includes('GYM_NOT_WRITABLE'),
  'la invitación al equipo de un gimnasio suspendido no se acepta');
await csStatus(csS, 'closed');
ok((await err(() => as(cs.nuevo, 'aal1', `select public.accept_member_invite($1)`, [csTok])))?.includes('GYM_NOT_WRITABLE'), 'ni el de uno cerrado');
ok((await err(() => as(cs.nuevo, 'aal1', `select public.accept_staff_invite($1)`, [csStaffTok])))?.includes('GYM_NOT_WRITABLE'), 'ni la de uno cerrado');
await csStatus(csS, 'active');
ok(!!(await as(cs.nuevo, 'aal1', `select public.accept_staff_invite($1) r`, [csStaffTok])).rows[0].r.gym_id
  && !!(await as(cs.nuevo, 'aal1', `select public.accept_chain_staff_invite($1) r`, [csChainTok])).rows[0].r.chain_id,
  'con los gimnasios activos, las mismas invitaciones al equipo y a la cadena andan');
// Auditoría 4 (menor · 20261209050007): quien pidió el pase y ya no es del equipo no lo cancela; otro dueño sí.
await db.query(`update public.gym_staff set status='revoked', revoked_at=now() where gym_id=$1 and user_id=$2`, [csS, cs.holder]);
ok((await err(() => as(cs.holder, 'aal2', `select public.cancel_member_transfer($1)`, [csTr])))?.includes('FORBIDDEN'),
  'quien pidió el pase y ya no es del equipo no lo cancela');
await as(cs.ownS, 'aal2', `select public.cancel_member_transfer($1)`, [csTr]);
ok((await db.query(`select status from public.member_transfers where id=$1`, [csTr])).rows[0].status === 'cancelled', 'un dueño del gimnasio de origen sí');
ok((await as(cs.nuevo, 'aal1', `select public.accept_member_invite($1) r`, [csTok])).rows[0].r.gym_member_id === csUnlinked,
  'con el gimnasio activo, el mismo link vincula');
// Auditoría 3, hallazgo 19: la limpieza diaria borra a los 180 días la bandeja y los envíos fallidos; la cola queda.
await db.query(`insert into public.notifications (user_id, template, dedupe_key, created_at) values
  ($1, 'test.v1', 'limpieza:vieja', now() - interval '181 days'), ($1, 'test.v1', 'limpieza:nueva', now() - interval '179 days')`, [U.athlete]);
await db.query(`insert into public.notification_deliveries (user_id, channel, template, status, dedupe_key, created_at) values
  ($1, 'email', 'test.v1', 'failed', 'limpieza:fallida-vieja', now() - interval '181 days'),
  ($1, 'email', 'test.v1', 'failed', 'limpieza:fallida-nueva', now() - interval '179 days'),
  ($1, 'email', 'test.v1', 'pending', 'limpieza:pendiente-vieja', now() - interval '181 days')`, [U.athlete]);
await db.query(`select private.job_cleanup()`);
const lpLeft = (await db.query(`select array_agg(dedupe_key order by dedupe_key) k from (
  select dedupe_key from public.notifications union all select dedupe_key from public.notification_deliveries) x
  where dedupe_key like 'limpieza:%'`)).rows[0].k;
ok(JSON.stringify(lpLeft) === JSON.stringify(['limpieza:fallida-nueva', 'limpieza:nueva', 'limpieza:pendiente-vieja']),
  'la limpieza borra la bandeja y los fallidos de más de 180 días y deja la cola: ' + JSON.stringify(lpLeft));

// Decisiones del dueño 13/12 (20261213010001..3): deuda vencida en Socios, Pendiente sin archivados y base del recargo.
await db.transaction(async (tx) => {
  const asTx = async (user, sql, params = []) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: user, aal: 'aal2', role: 'authenticated' })]);
    await tx.query(`set local role authenticated`);
    const r = await tx.query(sql, params);
    await tx.query(`reset role`);
    return r;
  };
  // El savepoint deshace también el rol: el error no deja la transacción abortada ni con el rol puesto.
  const errTx = async (user, sql, params = []) => {
    await tx.query(`savepoint e`);
    try { await asTx(user, sql, params); await tx.query(`release savepoint e`); return null; }
    catch (e) { await tx.query(`rollback to savepoint e`); return e.message; }
  };
  // Socio con una cuota de $10.000 vencida hace 10 días y otra de $10.000 que vence en 5.
  const d13Member = async (name) => {
    const member = (await tx.query(`insert into public.gym_members (gym_id, display_name, source, status) values ($1,$2,'manual','active') returning id`, [gA, name])).rows[0].id;
    const ms = (await tx.query(`insert into public.memberships (gym_id, gym_member_id, plan_id, start_date, anchor_date)
      values ($1,$2,$3,current_date - 10,current_date - 10) returning id`, [gA, member, monthly])).rows[0].id;
    await tx.query(`select private.emit_invoices_for_membership($1)`, [ms]);
    await tx.query(`alter table public.invoices disable trigger invoices_guard`);
    await tx.query(`update public.invoices set amount = 10000, created_at = now() - interval '10 days' where membership_id=$1`, [ms]);
    await tx.query(`alter table public.invoices enable trigger invoices_guard`);
    return { member, ms };
  };
  const today = (await tx.query(`select private.gym_today($1) d`, [gA])).rows[0].d;
  const due = await d13Member('D13 Debe vencido');
  await tx.query(`insert into public.invoices (gym_id,gym_member_id,membership_id,period_index,period_start,period_end,due_date,amount,currency,plan_price_id)
    select i.gym_id,i.gym_member_id,i.membership_id,90,current_date + 5,current_date + 34,current_date + 5,10000,i.currency,i.plan_price_id
      from public.invoices i where i.membership_id=$1 and i.period_index=0`, [due.ms]);
  const notYet = await d13Member('D13 No vencido');
  await tx.query(`alter table public.invoices disable trigger invoices_guard`);
  await tx.query(`update public.invoices set due_date = current_date + 3 where membership_id=$1`, [notYet.ms]);
  await tx.query(`alter table public.invoices enable trigger invoices_guard`);
  const afterCancel = await d13Member('D13 Después de la baja');
  await tx.query(`update public.memberships set cancel_effective_date = current_date - 10 where id=$1`, [afterCancel.ms]);

  // A. Socios: la columna y el filtro cuentan solo lo vencido; la ficha sigue con todo el saldo.
  const listed = (await asTx(U.recA, `select public.search_gym_members($1,'D13',null,'active',100,0,null) r`, [gA])).rows[0].r;
  const row = (name) => listed.find((x) => x.display_name === name);
  ok(Number(row('D13 Debe vencido').balance_due) === 10000 && Number(row('D13 No vencido').balance_due) === 0
     && Number(row('D13 Después de la baja').balance_due) === 0,
    'la deuda de la lista suma solo lo vencido y no la cuota posterior a la baja: ' + listed.map((x) => x.balance_due).join(','));
  const filtered = (await asTx(U.recA, `select public.search_gym_members($1,'D13',null,'active',100,0,'deuda') r`, [gA])).rows[0].r;
  ok(filtered.length === 1 && filtered[0].display_name === 'D13 Debe vencido', 'el filtro «Con deuda» trae solo al que tiene algo vencido');
  const ficha = (await asTx(U.recA, `select public.get_gym_member($1,$2) r`, [gA, due.member])).rows[0].r;
  ok(Number(ficha.balance_due) === 20000, 'la ficha muestra todo el saldo pendiente, vencido o no');
  const debtors = (await asTx(U.recA, `select public.list_debtors($1) r`, [gA])).rows[0].r.items.filter((x) => x.display_name.startsWith('D13'));
  ok(debtors.length === 1 && Number(debtors[0].overdue_total) === Number(row('D13 Debe vencido').balance_due), 'y la deuda de la lista coincide con Morosos');

  // B. Pendiente: no cuenta fichas archivadas.
  const pending = async () => Number((await tx.query(`select private.gym_report($1,$2,$2) r`, [gA, today])).rows[0].r.pending_total);
  const before = await pending();
  await tx.query(`update public.gym_members set status='archived' where id=$1`, [due.member]);
  const after = await pending();
  ok(before - after === 20000, 'archivar la ficha saca su saldo de «Pendiente»: ' + before + ' → ' + after);
  ok(Number((await asTx(U.recA, `select public.get_gym_member($1,$2) r`, [gA, due.member])).rows[0].r.balance_due) === 20000,
    'la deuda del archivado se sigue viendo en su ficha');
  await tx.query(`update public.gym_members set status='active' where id=$1`, [due.member]);

  // C. Base del recargo en porcentaje: solo el dueño, validada y auditada.
  const settings = `select public.update_gym_settings($1,7,5,7,'percent',10,0,21,$2)`;
  ok((await errTx(U.recA, settings, [gA, 'balance']))?.includes('FORBIDDEN'), 'la recepción no cambia la base del recargo');
  ok((await errTx(U.ownerA, settings, [gA, 'saldo']))?.includes('INVALID_INPUT'), 'una base desconocida se rechaza');
  await asTx(U.ownerA, settings, [gA, 'balance']);
  const savedBase = async () => (await tx.query(`select late_fee_percent_base b from public.gym_settings where gym_id=$1`, [gA])).rows[0].b;
  const audited = (await tx.query(`select metadata from public.audit_logs where action='gym.settings' and gym_id=$1 order by occurred_at desc, id desc limit 1`, [gA])).rows[0].metadata;
  ok((await savedBase()) === 'balance' && audited.late_fee_percent_base === 'balance' && audited.late_fee_percent_base_before === 'invoice',
    'el dueño elige «sobre lo que todavía debe» y queda auditado: ' + JSON.stringify(audited));
  await asTx(U.ownerA, `select public.update_gym_settings($1,7,5,7,'percent',10,0,21)`, [gA]);
  ok((await savedBase()) === 'balance', 'guardar sin la base (la app anterior) no la pisa');

  // Cuota de $10.000; uno pagó $6.666,67 (debe $3.333,33) y otro la pagó entera. Recargo 10 %, sin gracia.
  const partial = await d13Member('D13 Pagó una parte');
  const paidAll = await d13Member('D13 Pagó todo');
  await asTx(U.recA, `select public.register_payment($1,$2,6666.67,'cash',now(),gen_random_uuid())`, [gA, partial.member]);
  await asTx(U.recA, `select public.register_payment($1,$2,10000,'cash',now(),gen_random_uuid())`, [gA, paidAll.member]);
  await tx.query(`update public.gym_settings set late_fees_from = null where gym_id=$1`, [gA]);
  const fee = async (ms) =>
    (await tx.query(`select coalesce(sum(a.amount),0)::text s, count(*)::int n from public.invoice_adjustments a join public.invoices i on i.id=a.invoice_id
                      where i.membership_id=$1 and a.kind='late_fee'`, [ms])).rows[0];
  await tx.query(`savepoint fees`);
  await tx.query(`update public.gym_settings set late_fee_percent_base='invoice' where gym_id=$1`, [gA]);
  await tx.query(`select private.job_apply_late_fees()`);
  const onInvoice = await fee(partial.ms);
  ok(onInvoice.n === 1 && Number(onInvoice.s) === 1000, 'sobre la cuota completa, el 10 % de $10.000 es $1.000 aunque haya pagado una parte: ' + onInvoice.s);
  ok((await fee(paidAll.ms)).n === 0, 'la cuota pagada no lleva recargo');
  await tx.query(`rollback to savepoint fees`);
  await tx.query(`select private.job_apply_late_fees()`);
  const onBalance = await fee(partial.ms);
  ok(onBalance.n === 1 && onBalance.s === '333.33', 'sobre lo que debe, el 10 % de $3.333,33 es $333,33 (redondeo a centavos): ' + onBalance.s);
  ok((await fee(paidAll.ms)).n === 0, 'con base «saldo» y saldo cero no hay recargo');
  await tx.rollback();
});

// Decisiones del 13/12/2026 (grupo SaaS).
// A · Facturas de GymBrOS que se pisan: la Admin pregunta con admin_saas_invoice_overlaps (solo vigentes, extremos incluidos).
const d13Owner = '00000000-0000-0000-0000-000000d13a01';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'d13-a@x.com',now())`, [d13Owner]);
await as(d13Owner, 'aal1', `select public.upsert_my_profile('Nombre', true, 't1', 'p1')`);
const d13Gym = (await as(d13Owner, 'aal2', `select public.create_gym('Gym D13','gym-d13','Central') id`)).rows[0].id;
await db.query(`insert into public.saas_invoices (gym_id, plan_code, period_start, period_end, due_date, amount, issued_by, voided_at, void_reason) values
  ($1,'estandar','2026-12-01','2026-12-31','2026-12-10',30000,$2,null,null),
  ($1,'estandar','2027-01-01','2027-01-31','2027-01-10',30000,$2,now(),'emitida por error')`, [d13Gym, finUser]);
const d13Overlaps = async (from, to) => (await as(finUser, 'aal2', `select public.admin_saas_invoice_overlaps($1,$2,$3) r`, [d13Gym, from, to])).rows[0].r;
const d13Edge = await d13Overlaps('2026-12-31', '2027-01-30');
ok(d13Edge.length === 1 && d13Edge[0].period_start === '2026-12-01' && d13Edge[0].period_end === '2026-12-31',
  'arrancar el último día de otra factura ya la pisa');
ok((await d13Overlaps('2027-01-01', '2027-01-31')).length === 0 && (await d13Overlaps('2026-11-01', '2026-11-30')).length === 0,
  'el mes anterior y el siguiente no se pisan (la anulada no cuenta)');
ok((await err(() => as(sopUser, 'aal2', `select public.admin_saas_invoice_overlaps($1,'2026-12-01','2026-12-31')`, [d13Gym])))?.includes('FORBIDDEN')
  && (await err(() => as(d13Owner, 'aal2', `select public.admin_saas_invoice_overlaps($1,'2026-12-01','2026-12-31')`, [d13Gym])))?.includes('FORBIDDEN'),
  'las facturas que se pisan las consulta solo finanzas o superadmin');
ok((await err(() => as(finUser, 'aal2', `select public.admin_saas_invoice_overlaps($1,'2026-12-31','2026-12-01')`, [d13Gym])))?.includes('INVALID_INPUT'),
  'un período al revés no se consulta');
ok((await err(() => as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2026-12-15','2027-01-14','2026-12-20',1000)`, [d13Gym])))?.includes('INVOICE_OVERLAP'),
  'la emisión sin confirmación frena el cruce aunque otra persona haya emitido recién');
ok(!!(await as(finUser, 'aal2', `select public.admin_issue_saas_invoice($1,'2026-12-15','2027-01-14','2026-12-20',1000,true) r`, [d13Gym])).rows[0].r.invoice_id,
  'confirmada en la Admin, la factura que se pisa se emite');

// B · Fin de la prueba: Max en prueba con 7 de equipo y 3 sedes pasa a Estándar. Quedan todos; no se suma nadie.
const d13b = { owner: '00000000-0000-0000-0000-000000d13b00' };
for (let i = 1; i <= 7; i++) d13b['s' + i] = `00000000-0000-0000-0000-000000d13b0${i}`;
for (const [k, id] of Object.entries(d13b)) {
  await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())`, [id, 'd13b-' + k + '@x.com']);
  await as(id, 'aal1', `select public.upsert_my_profile('Nombre', true, 't1', 'p1')`);
}
const tpGym = (await as(d13b.owner, 'aal2', `select public.create_gym('Gym Prueba Max','gym-prueba-max','Central') id`)).rows[0].id;
await db.query(`update public.gym_saas_subscriptions set plan_code='max', status='trialing', trial_ends_on=current_date + 3 where gym_id=$1`, [tpGym]);
for (let i = 1; i <= 6; i++)
  await db.query(`insert into public.gym_staff (gym_id,user_id,role) values ($1,$2,'trainer')`, [tpGym, d13b['s' + i]]);
await as(d13b.owner, 'aal2', `select public.create_branch($1,'Norte',null)`, [tpGym]);
await as(d13b.owner, 'aal2', `select public.create_branch($1,'Sur',null)`, [tpGym]);
// Una invitación hecha en la prueba, todavía sin aceptar: con el plan nuevo tampoco suma.
const tpTok = (await as(d13b.owner, 'aal2', `select public.invite_staff($1,$2,'d•••@x.com','trainer') t`, [tpGym, sha256('d13b-s7@x.com')])).rows[0].t;
const tpChoose = (await as(d13b.owner, 'aal2', `select public.choose_saas_plan($1,'estandar') r`, [tpGym])).rows[0].r;
ok(tpChoose.plan_code === 'estandar' && tpChoose.status === 'active', 'al terminar la prueba elige Estándar aunque tenga 7 de equipo y 3 sedes');
const tpPlan = (await as(d13b.owner, 'aal2', `select public.my_gym_plan($1) p`, [tpGym])).rows[0].p;
ok(tpPlan.limits.staff.used === 8 && tpPlan.limits.staff.max === 5 && tpPlan.limits.branches.used === 3 && tpPlan.limits.branches.max === 1,
  'el equipo y las sedes quedan (7 + 1 invitación de 5; 3 sedes de 1): ' + JSON.stringify(tpPlan.limits));
ok((await err(() => as(d13b.owner, 'aal2', `select public.invite_staff($1,$2,'n•••@x.com','trainer')`, [tpGym, sha256('d13b-nuevo@x.com')])))?.includes('STAFF_LIMIT_REACHED'),
  'por encima del tope no se invita a nadie más');
ok((await err(() => as(d13b.s7, 'aal1', `select public.accept_staff_invite($1)`, [tpTok])))?.includes('STAFF_INVITE_OVER_LIMIT'),
  'ni se acepta la invitación que quedó de la prueba');
ok((await err(() => as(d13b.owner, 'aal2', `select public.create_branch($1,'Oeste',null)`, [tpGym])))?.includes('BRANCHES_NOT_IN_PLAN'),
  'ni se suma otra sede');
const tpNorte = (await db.query(`select id from public.gym_branches where gym_id=$1 and name='Norte'`, [tpGym])).rows[0].id;
await as(d13b.owner, 'aal2', `select public.update_branch($1,'Norte',null,false)`, [tpNorte]);
ok((await err(() => as(d13b.owner, 'aal2', `select public.update_branch($1,'Norte',null,true)`, [tpNorte])))?.includes('BRANCHES_NOT_IN_PLAN'),
  'desactivar una sede anda, pero reactivarla por encima del tope no');
const tpS1 = (await db.query(`select id from public.gym_staff where gym_id=$1 and user_id=$2`, [tpGym, d13b.s1])).rows[0].id;
await as(d13b.owner, 'aal2', `select public.revoke_staff($1,$2)`, [tpGym, tpS1]);
ok((await db.query(`select status from public.gym_staff where id=$1`, [tpS1])).rows[0].status === 'revoked', 'sacar a alguien del equipo se puede');
ok((await err(() => as(d13b.owner, 'aal2', `select public.choose_saas_plan($1,'free')`, [tpGym])))?.includes('PLAN_TOO_SMALL'),
  'fuera de la prueba, bajar a un plan que no alcanza sigue frenando');

// B · La prueba vence sola (el job la pasa a Gratis con lo de más): después puede subir a Estándar sin sacar a nadie.
const d13j = { owner: '00000000-0000-0000-0000-000000d13e00' };
for (let i = 1; i <= 6; i++) d13j['s' + i] = `00000000-0000-0000-0000-000000d13e0${i}`;
for (const [k, id] of Object.entries(d13j)) {
  await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())`, [id, 'd13j-' + k + '@x.com']);
  await as(id, 'aal1', `select public.upsert_my_profile('Nombre', true, 't1', 'p1')`);
}
const tjGym = (await as(d13j.owner, 'aal2', `select public.create_gym('Gym Vence Solo','gym-vence-solo','Central') id`)).rows[0].id;
await db.query(`update public.gym_saas_subscriptions set plan_code='max', status='trialing', trial_ends_on=current_date + 3 where gym_id=$1`, [tjGym]);
for (let i = 1; i <= 6; i++)
  await db.query(`insert into public.gym_staff (gym_id,user_id,role) values ($1,$2,'trainer')`, [tjGym, d13j['s' + i]]);
await as(d13j.owner, 'aal2', `select public.create_branch($1,'Norte',null)`, [tjGym]);
await as(d13j.owner, 'aal2', `select public.create_branch($1,'Sur',null)`, [tjGym]);
await db.query(`update public.gym_saas_subscriptions set trial_ends_on = current_date - 1 where gym_id=$1`, [tjGym]);
await db.query(`select private.job_saas_lifecycle()`);
const tjSub = (await db.query(`select plan_code, status from public.gym_saas_subscriptions where gym_id=$1`, [tjGym])).rows[0];
ok(tjSub.plan_code === 'free' && tjSub.status === 'active', 'la prueba que vence sola queda en Gratis');
const tjChoose = (await as(d13j.owner, 'aal2', `select public.choose_saas_plan($1,'estandar') r`, [tjGym])).rows[0].r;
ok(tjChoose.plan_code === 'estandar' && tjChoose.status === 'active',
  'desde Gratis con 7 de equipo y 3 sedes sube a Estándar (no es una bajada)');
ok((await db.query(`select count(*)::int n from public.gym_staff where gym_id=$1 and status='active'`, [tjGym])).rows[0].n === 7,
  'y nadie sale del equipo');
await db.query(`update public.gym_saas_subscriptions set plan_code='max', status='active' where gym_id=$1`, [tjGym]);
ok((await err(() => as(d13j.owner, 'aal2', `select public.choose_saas_plan($1,'estandar')`, [tjGym])))?.includes('PLAN_TOO_SMALL'),
  'Max activo → Estándar con 7 de equipo sí es una bajada y frena');

// C · Invitar a una cadena: un solo código para el gimnasio que no existe, está en Gratis o en otra cadena.
const ciOwner = '00000000-0000-0000-0000-000000d13c01';
await db.query(`insert into auth.users(id,email,email_confirmed_at) values ($1,'d13-c@x.com',now())`, [ciOwner]);
await as(ciOwner, 'aal1', `select public.upsert_my_profile('Nombre', true, 't1', 'p1')`);
await as(ciOwner, 'aal2', `select public.create_gym('Ci Free','ci-free','Central')`);
// Lo del invitado vuelve como {error} (para que cuente en el tope por hora); lo del titular, como excepción.
const ciInvite = (slug) => err(async () => {
  const r = (await as(cs.holder, 'aal2', `select public.invite_gym_to_chain($1,$2) r`, [csChain, slug])).rows[0].r;
  if (r?.error) throw new Error(r.error);
});
ok((await ciInvite('ci-nadie'))?.includes('INVITE_NOT_POSSIBLE') && (await ciInvite('ci-free'))?.includes('INVITE_NOT_POSSIBLE'),
  'invitar a un @usuario que no existe o a un gimnasio Gratis da el mismo error');
const ciOther = (await as(d13b.owner, 'aal2', `select public.create_chain($1,'Otra cadena') id`, [(await db.query(
  `update public.gym_saas_subscriptions set plan_code='max' where gym_id=$1 returning gym_id`, [tpGym])).rows[0].gym_id])).rows[0].id;
ok(!!ciOther && (await ciInvite('gym-prueba-max'))?.includes('INVITE_NOT_POSSIBLE'), 'y a uno que está en otra cadena, también');
ok((await ciInvite('cad-sede'))?.includes('ALREADY_EXISTS'), 'el que ya está en mi cadena sigue diciendo que ya está');
await db.query(`delete from public.rate_limits where bucket = 'chain_invite:' || $1`, [cs.holder]);
for (let i = 0; i < 30; i++) await ciInvite('ci-nadie');
ok((await ciInvite('ci-nadie'))?.includes('RATE_LIMITED'), 'los intentos fallidos cuentan: el 31.º de la hora frena');

// D13 (20261213040001): los textos libres del staff llegan cifrados. La RPC rechaza el texto en claro y un
// cifrado demasiado largo; la tabla, la auditoría y el aviso guardan el cifrado tal cual.
const d13Plain = 'se cobró dos veces el mismo mes';
const d13Ms = (await db.query(`select id from public.memberships where gym_id=$1 and status='active' and cancel_effective_date is null limit 1`, [gA])).rows[0].id;
const d13Rejects = [
  [U.recA, `select public.void_payment($1, gen_random_uuid(), $2)`, [gA, d13Plain], 'anular un pago'],
  [U.ownerA, `select public.void_invoice($1, gen_random_uuid(), $2)`, [gA, d13Plain], 'anular una cuota'],
  [U.recA, `select public.cancel_membership($1, $2, current_date + 1, $3)`, [gA, d13Ms, d13Plain], 'dar de baja'],
  [U.recA, `select public.archive_gym_member($1, gen_random_uuid(), $2)`, [gA, d13Plain], 'archivar una ficha'],
  [U.recA, `select public.register_payment($1, gen_random_uuid(), 100, 'cash', now(), gen_random_uuid(), null, $2)`, [gA, d13Plain], 'la nota de un pago'],
  [U.admin, `select public.admin_open_access_grant($1, null, 'contact', $2, 10)`, [gA, d13Plain], 'abrir un acceso de emergencia'],
  [U.admin, `select public.admin_create_promo_code('D13-NOTA', 'percent_off', null, null, 10, 1, null, null, $1)`, [d13Plain], 'la nota de un código'],
];
for (const [user, sql, params, label] of d13Rejects) {
  ok((await err(() => as(user, 'aal2', sql, params)))?.includes('INVALID_INPUT'), `${label}: rechaza el texto en claro`);
  const tooLong = ENC('x'.repeat(2100));
  ok((await err(() => as(user, 'aal2', sql, params.map((v) => (v === d13Plain ? tooLong : v)))))?.includes('INVALID_INPUT'),
    `${label}: rechaza un cifrado más largo que el tope`);
}
ok((await err(() => as(U.recA, 'aal2', `select public.void_payment($1, gen_random_uuid(), $2)`, [gA, 'v1:k1:corto:corto:corto'])))?.includes('INVALID_INPUT'),
  'un texto que solo empieza con v1: no pasa por cifrado');
const d13Void = (await db.query(`select reason from public.payment_voids where payment_id=$1`, [p2])).rows[0].reason;
ok(d13Void === ENC('cargado por error'), 'el motivo de la anulación se guarda cifrado, tal cual llega');
ok((await db.query(`select reason from public.audit_logs where action='payment.void' and target_id=$1`, [p2])).rows[0].reason === d13Void,
  'la auditoría guarda el mismo cifrado, no el texto');
const d13Clear = (await db.query(`select count(*)::int n from public.audit_logs
  where action in ('payment.void','invoice.void','membership.cancel','member.archive','admin.access_grant','admin.reveal_phone')
    and reason is not null and not private.is_staff_text(reason, 500)`)).rows[0].n;
ok(d13Clear === 0, `ninguna auditoría de estos motivos queda en claro (${d13Clear})`);
const d13Notices = (await db.query(`select count(*)::int n, count(*) filter (where private.is_staff_text(payload->>'reason', 500))::int enc
  from (select payload from public.notifications where template='support_access.v1'
        union all select payload from public.notification_deliveries where template='support_access.v1' and payload ? 'reason') x`)).rows[0];
ok(d13Notices.n > 0 && d13Notices.enc === d13Notices.n, 'el aviso y el mail de acceso de soporte llevan el motivo cifrado');
ok((await db.query(`select note from public.promo_codes where code='PF-MAX30'`)).rows[0].note === ENC('piloto'), 'la nota del código se guarda cifrada');
// Inmutables: solo la secret key (service_role) cambia el texto, solo hacia un cifrado y sin tocar nada más.
const d13Inv = (await db.query(`select id from public.invoices where gym_id=$1 and voided_at is not null and void_reason like 'v1:%' limit 1`, [gA])).rows[0].id;
const asService = (sql, params = []) => db.transaction(async (tx) => { await tx.query(`set local role service_role`); return tx.query(sql, params); });
ok((await err(() => asService(`update public.payment_voids set reason=$2 where payment_id=$1`, [p2, ENC('recifrado')]))) === null
  && (await db.query(`select reason from public.payment_voids where payment_id=$1`, [p2])).rows[0].reason === ENC('recifrado'),
  'la herramienta de llaves recifra el motivo de una anulación');
ok((await err(() => asService(`update public.audit_logs set reason=$2 where action='payment.void' and target_id=$1`, [p2, ENC('recifrado')]))) === null,
  'y el de la auditoría');
const d13Other = (await db.query(`select id from public.audit_logs where reason is not null
  and action not in ('payment.void','invoice.void','membership.cancel','member.archive','admin.access_grant','admin.reveal_phone',
    'member.unlink','member.number','admin.gym_plan','admin.gym_trial','admin.gym_price','admin.early_access','admin.gym_status',
    'admin.saas_invoice_void','admin.roadmap_option') limit 1`)).rows[0]?.id;
ok(d13Other && (await err(() => asService(`update public.audit_logs set reason=$2 where id=$1`, [d13Other, ENC('reescrito')])))?.includes('IMMUTABLE_ROW'),
  'pero el motivo de otra acción de la auditoría sigue sin cambiar, ni con la secret key');
ok((await err(() => asService(`update public.invoices set void_reason=$2 where id=$1`, [d13Inv, ENC('recifrado')]))) === null,
  'y el de una cuota anulada');
ok((await err(() => asService(`update public.payment_voids set reason='en claro de nuevo' where payment_id=$1`, [p2])))?.includes('IMMUTABLE_ROW'),
  'pero no vuelve a poner texto en claro');
ok((await err(() => asService(`update public.payment_voids set reason=$2, voided_by=$3 where payment_id=$1`, [p2, ENC('otro'), U.ownerA])))?.includes('IMMUTABLE_ROW'),
  'ni cambia otra columna junto con el texto');
ok((await err(() => asService(`update public.payments set amount=1 where id=$1`, [p1])))?.includes('IMMUTABLE_ROW'), 'el pago sigue inmutable');
ok((await err(() => asService(`update public.payments set notes=$2 where id=$1`, [p1, ENC('nota nueva')])))?.includes('IMMUTABLE_ROW'),
  'ni agrega una nota que no estaba');
ok((await err(() => asService(`update public.invoices set void_reason=$2, amount=1 where id=$1`, [d13Inv, ENC('otro')])))?.includes('IMMUTABLE_ROW'),
  'ni toca el monto de una cuota anulada');
ok((await err(() => asService(`delete from public.payment_voids where payment_id=$1`, [p2])))?.includes('IMMUTABLE_ROW'), 'ni borra');
ok((await err(() => db.query(`update public.payment_voids set reason=$2 where payment_id=$1`, [p2, ENC('sin la llave')])))?.includes('IMMUTABLE_ROW'),
  'fuera de la secret key, el texto de un inmutable no cambia');

// D13 (20261213070001): los motivos que faltaban, con el mismo patrón. Cada RPC rechaza el texto en claro y un
// cifrado demasiado largo; la tabla y la auditoría guardan el cifrado; la secret key solo lo recifra.
const d13bRejects = [
  [U.ownerA, `select public.add_invoice_adjustment($1, gen_random_uuid(), 'discount', -1, $2)`, [gA, d13Plain], 'ajustar una cuota'],
  [U.ownerA, `select public.set_member_number($1, gen_random_uuid(), 777, $2)`, [gA, d13Plain], 'cambiar el número de socio'],
  [U.ownerA, `select public.unlink_gym_member($1, gen_random_uuid(), $2)`, [gA, d13Plain], 'desvincular una cuenta'],
  [U.admin, `select public.admin_change_gym_plan($1, 'plus', $2)`, [gA, d13Plain], 'cambiar el plan'],
  [U.admin, `select public.admin_extend_trial($1, current_date + 5, $2)`, [gA, d13Plain], 'extender la prueba'],
  [U.admin, `select public.admin_set_price_override($1, 1000, $2)`, [gA, d13Plain], 'fijar un precio especial'],
  [U.admin, `select public.admin_set_early_access($1, true, $2)`, [gA, d13Plain], 'sumar al grupo beta'],
  [U.admin, `select public.admin_set_gym_status($1, 'active', $2)`, [gA, d13Plain], 'cambiar el estado'],
  [U.admin, `select public.admin_void_saas_invoice(gen_random_uuid(), $1)`, [d13Plain], 'anular una factura SaaS'],
  [U.admin, `select public.admin_save_roadmap_option(null, 'Opción D13', null, false, $1)`, [d13Plain], 'guardar una opción de votos'],
];
for (const [user, sql, params, label] of d13bRejects) {
  ok((await err(() => as(user, 'aal2', sql, params)))?.includes('INVALID_INPUT'), `${label}: rechaza el texto en claro`);
  ok((await err(() => as(user, 'aal2', sql, params.map((v) => (v === d13Plain ? ENC('x'.repeat(2100)) : v)))))?.includes('INVALID_INPUT'),
    `${label}: rechaza un cifrado más largo que el tope`);
}
const d13bActions = ['member.unlink', 'member.number', 'admin.gym_plan', 'admin.gym_trial', 'admin.gym_price', 'admin.early_access',
  'admin.gym_status', 'admin.saas_invoice_void', 'admin.roadmap_option'];
const d13bAudit = (await db.query(`select count(*)::int n, count(*) filter (where not private.is_staff_text(reason, 500))::int plain
  from public.audit_logs where action = any($1) and reason is not null`, [d13bActions])).rows[0];
ok(d13bAudit.n >= 7 && d13bAudit.plain === 0, `ninguna auditoría de los motivos nuevos queda en claro (${d13bAudit.plain} de ${d13bAudit.n})`);
const d13bTables = (await db.query(`select
  (select count(*) from public.invoice_adjustments where created_by is not null and not private.is_staff_text(reason, 300))::int adj,
  (select count(*) from public.invoice_adjustments where created_by is not null)::int adj_n,
  (select count(*) from public.gym_status_events where not private.is_staff_text(reason, 500))::int st,
  -- Las facturas SaaS anuladas a mano más arriba (texto viejo en claro) no pasan por la RPC: se miran las de la RPC.
  (select count(*) from public.saas_invoices where void_reason = $1)::int si`, [ENC('factura de prueba mal emitida')])).rows[0];
ok(d13bTables.adj_n > 0 && d13bTables.adj + d13bTables.st === 0 && d13bTables.si >= 2,
  'ajustes, historial de estados y facturas SaaS anuladas guardan el cifrado: ' + JSON.stringify(d13bTables));
ok((await db.query(`select reason from public.audit_logs where action='member.number' order by occurred_at desc limit 1`)).rows[0].reason === ENC('el de papel'),
  'la auditoría del número de socio guarda el cifrado tal cual llega');
const d13bAdj = (await db.query(`select id from public.invoice_adjustments where created_by is not null limit 1`)).rows[0].id;
const d13bStatus = (await db.query(`select id from public.gym_status_events limit 1`)).rows[0].id;
const d13bAuditRow = (await db.query(`select id from public.audit_logs where action='admin.gym_status' and reason is not null limit 1`)).rows[0].id;
ok((await err(() => asService(`update public.invoice_adjustments set reason=$2 where id=$1`, [d13bAdj, ENC('recifrado')]))) === null
  && (await err(() => asService(`update public.gym_status_events set reason=$2 where id=$1`, [d13bStatus, ENC('recifrado')]))) === null
  && (await err(() => asService(`update public.audit_logs set reason=$2 where id=$1`, [d13bAuditRow, ENC('recifrado')]))) === null,
  'la herramienta de llaves recifra el motivo de un ajuste, de un cambio de estado y su auditoría');
ok((await err(() => asService(`update public.invoice_adjustments set reason='en claro' where id=$1`, [d13bAdj])))?.includes('IMMUTABLE_ROW')
  && (await err(() => asService(`update public.invoice_adjustments set reason=$2, amount=-2 where id=$1`, [d13bAdj, ENC('otro')])))?.includes('IMMUTABLE_ROW')
  && (await err(() => asService(`delete from public.gym_status_events where id=$1`, [d13bStatus])))?.includes('IMMUTABLE_ROW'),
  'pero no pone texto en claro, no toca el monto y no borra');
ok((await err(() => db.query(`update public.gym_status_events set reason=$2 where id=$1`, [d13bStatus, ENC('sin la llave')])))?.includes('IMMUTABLE_ROW'),
  'fuera de la secret key, el historial de estados no cambia');

// Decisión del dueño (13/12/2026): audit_logs se guarda un año. La tarea nocturna borra lo de más de un año,
// deja lo de 364 días, y fuera de ella la tabla sigue sin admitir borrados ni cambios.
await db.query(`insert into public.audit_logs (occurred_at, actor_kind, action) values
  (now() - interval '366 days', 'system', 'test.purga_vieja'), (now() - interval '364 days', 'system', 'test.purga_nueva')`);
const purgeLeft = async () => (await db.query(`select array_agg(action order by action) a from public.audit_logs where action like 'test.purga_%'`)).rows[0].a;
ok((await err(() => db.query(`delete from public.audit_logs where action = 'test.purga_vieja'`)))?.includes('IMMUTABLE_ROW'),
  'sin la tarea, ni el dueño de la base borra auditoría vieja');
ok((await err(() => db.transaction(async (tx) => {
  await tx.query(`select set_config('gymbros.purge_audit_logs', 'on', true)`);
  await tx.query(`delete from public.audit_logs where action = 'test.purga_nueva'`);
})))?.includes('IMMUTABLE_ROW'), 'con la marca prendida igual no se borra lo de menos de un año');
ok((await err(() => db.transaction(async (tx) => {
  await tx.query(`select set_config('gymbros.purge_audit_logs', 'on', true)`);
  await tx.query(`update public.audit_logs set reason = 'x' where action = 'test.purga_vieja'`);
})))?.includes('IMMUTABLE_ROW'), 'con la marca prendida tampoco se cambia una fila');
ok((await err(() => as(U.admin, 'aal2', `delete from public.audit_logs`)))?.includes('permission denied'),
  'authenticated no borra auditoría');
ok((await err(() => as(U.admin, 'aal2', `select private.job_purge_audit_logs()`)))?.includes('permission denied'),
  'authenticated no corre la tarea de borrado');
await db.query(`select private.job_purge_audit_logs()`);
ok(JSON.stringify(await purgeLeft()) === JSON.stringify(['test.purga_nueva']),
  'la tarea borra lo de más de un año y deja lo de 364 días: ' + JSON.stringify(await purgeLeft()));
const purgeRun = (await db.query(`select ok, processed from public.job_runs where job = 'purge_audit_logs' order by id desc limit 1`)).rows[0];
ok(purgeRun?.ok === true && purgeRun.processed >= 1, 'la tarea queda en job_runs con lo que borró');
ok((await db.query(`select current_setting('gymbros.purge_audit_logs', true) v`)).rows[0].v !== 'on',
  'la marca no queda prendida después de la tarea');

// P2-09 / DEC-08 (13/12/2026): las 8 admin_* que piden código en pantalla exigen en la base un TOTP de hace
// menos de 5 minutos (claim amr). Las demás admin_* siguen pidiendo solo aal2.
const now = Math.floor(Date.now() / 1000);
const rtGym = gA;
const rtStatus = `select public.admin_set_gym_status($1, 'active', '${ENC("prueba de código reciente")}')`;
const rtCases = [
  [null, 'amr null'],
  [[], 'amr vacío'],
  [[{ method: 'password', timestamp: now }], 'solo contraseña'],
  [[{ method: 'totp', timestamp: now - 301 }], 'TOTP de hace más de 5 minutos'],
  [[{ method: 'totp', timestamp: String(now) }], 'timestamp que no es número'],
  [['totp'], 'amr en formato texto (sin hora)'],
  [{ method: 'totp', timestamp: now }, 'amr que no es una lista'],
];
for (const [amr, label] of rtCases)
  ok((await err(() => as(U.admin, 'aal2', rtStatus, [rtGym], amr)))?.includes('REAUTH_REQUIRED'), `admin_set_gym_status: ${label} da REAUTH_REQUIRED`);
ok((await err(() => as(U.admin, 'aal1', rtStatus, [rtGym], [{ method: 'totp', timestamp: now }])))?.includes('MFA_REQUIRED'),
  'aal1 con TOTP reciente sigue dando MFA_REQUIRED');
ok((await err(() => as(U.athlete, 'aal2', rtStatus, [rtGym])))?.includes('FORBIDDEN'), 'sin rol de plataforma, FORBIDDEN antes que el código');
ok(!(await err(() => as(U.admin, 'aal2', rtStatus, [rtGym], [{ method: 'password', timestamp: now - 3600 }, { method: 'totp', timestamp: now - 299 }]))),
  'TOTP de hace 4:59 pasa');
ok(!(await err(() => as(U.admin, 'aal2', rtStatus, [rtGym], [{ method: 'mfa/totp', timestamp: now }]))), 'el nombre mfa/totp también vale');
const rtSensitive = ['admin_change_gym_plan', 'admin_extend_trial', 'admin_set_price_override', 'admin_set_early_access',
  'admin_set_gym_courtesy', 'admin_set_gym_status', 'admin_set_platform_staff', 'admin_open_access_grant'];
const rtSrc = (await db.query(`select p.proname, count(*) filter (where p.prosrc like '%assert_platform_role%') apr,
  count(*) filter (where p.prosrc like '%assert_recent_totp%') rt
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'admin\\_%' group by 1`)).rows;
ok(rtSrc.length > 30 && rtSrc.every((r) => Number(r.apr) > 0), 'todas las admin_* pasan por assert_platform_role (aal2)');
ok(JSON.stringify(rtSrc.filter((r) => Number(r.rt) > 0).map((r) => r.proname).sort()) === JSON.stringify([...rtSensitive].sort()),
  'exactamente las 8 acciones graves exigen el código reciente: ' + rtSrc.filter((r) => Number(r.rt) > 0).map((r) => r.proname));
// Sin amr, una lectura y una acción no grave andan igual.
ok(!(await err(() => as(U.admin, 'aal2', `select public.admin_overview()`, [], []))), 'admin_overview no pide código reciente');
for (const fn of rtSensitive) {
  const args = (await db.query(`select pg_get_function_identity_arguments(p.oid) a from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = $1`, [fn])).rows[0].a.split(',').map(() => 'null');
  ok((await err(() => as(U.admin, 'aal2', `select public.${fn}(${args.join(',')})`, [], [])))?.includes('REAUTH_REQUIRED'),
    `${fn} sin código reciente da REAUTH_REQUIRED antes de validar`);
}

console.log(`\n${pass} OK, ${fail} fallas`);
process.exit(fail ? 1 : 0);

