// Ayudas compartidas por los E2E: variables locales, cuentas de prueba, código TOTP, llaves de acceso, mails de Mailpit y axe.
import { readFileSync } from 'node:fs';
import { randomBytes, randomUUID } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, type Page } from '@playwright/test';
import { TOTP } from 'otpauth';

function readEnv(file: string): Record<string, string> {
  try {
    return Object.fromEntries(
      readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .map((line) => /^([A-Z_]+)=(.*)$/.exec(line))
        .filter((m): m is RegExpExecArray => m !== null)
        .map((m) => [m[1], m[2]]),
    );
  } catch {
    return {};
  }
}
const env = { ...readEnv('apps/app/.env.local'), ...process.env } as Record<string, string>;
export const SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
const PUBLISHABLE = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (!SUPABASE_URL?.startsWith('http://127.0.0.1') && !SUPABASE_URL?.startsWith('http://localhost'))
  throw new Error('Los E2E corren solo contra Supabase local.');

// Los puertos se pueden correr (E2E_APP_PORT / E2E_ADMIN_PORT) cuando 3000 y 3001 los ocupa `next dev`.
export const APP = `http://localhost:${process.env.E2E_APP_PORT ?? 3000}`;
export const ADMIN = `http://localhost:${process.env.E2E_ADMIN_PORT ?? 3001}`;
const MAILPIT = 'http://127.0.0.1:54324';

/** Cliente con la secret key: solo para preparar datos que no tienen pantalla (p. ej. platform_staff). */
export const service = () => createClient(SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

/** Cliente como cualquier usuario (publishable key, con RLS). */
export const userClient = () => createClient(SUPABASE_URL, PUBLISHABLE, { auth: { persistSession: false } });

export const unique = (prefix: string) => `${prefix}-${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;

// Supabase rechaza un código ya usado en su ventana: si toca repetir, se espera al siguiente.
const lastCode = new Map<string, string>();
export async function totpCode(secret: string): Promise<string> {
  const totp = new TOTP({ secret });
  let code = totp.generate();
  while (code === lastCode.get(secret)) {
    await new Promise((r) => setTimeout(r, 1000));
    code = totp.generate();
  }
  lastCode.set(secret, code);
  return code;
}

/** Busca el último mail para `to` en Mailpit y devuelve el primer link que contenga `contains`. */
export async function linkFromMail(to: string, contains: string): Promise<string> {
  for (let i = 0; i < 30; i++) {
    const search = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`).then((r) =>
      r.json(),
    );
    const id = search.messages?.[0]?.ID;
    if (id) {
      const message = await fetch(`${MAILPIT}/api/v1/message/${id}`).then((r) => r.json());
      const href = [...String(message.HTML).matchAll(/href="([^"]+)"/g)]
        // Auth arma los links con el site_url (puerto 3000): se llevan al puerto donde corre la app bajo prueba.
        .map((m) => m[1].replaceAll('&amp;', '&').replace('http://localhost:3000', APP))
        .find((h) => h.includes(contains));
      if (href) return href;
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`No llegó el mail para ${to}`);
}

export type Account = { email: string; password: string; secret?: string; userId: string; client: SupabaseClient };

/** Cuenta confirmada con perfil (salvo `profile: false`) y, si `mfa`, con TOTP activo (sesión aal2 en `client`). Para lo que no es el recorrido bajo prueba. */
export async function createAccount(name: string, { mfa = true, profile = true } = {}): Promise<Account> {
  const email = `${unique('e2e')}@gymbros.test`;
  const password = randomBytes(12).toString('base64url');
  const { data, error } = await service().auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  const client = userClient();
  const signIn = await client.auth.signInWithPassword({ email, password });
  if (signIn.error) throw signIn.error;
  let secret: string | undefined;
  if (mfa) {
    const enroll = await client.auth.mfa.enroll({ factorType: 'totp' });
    if (enroll.error) throw enroll.error;
    secret = enroll.data.totp.secret;
    const verify = await client.auth.mfa.challengeAndVerify({ factorId: enroll.data.id, code: await totpCode(secret) });
    if (verify.error) throw verify.error;
  }
  // Sin perfil: la cuenta de quien entra solo por la Admin (en la App la mandarían a /onboarding).
  if (profile)
    await rpc(client, 'upsert_my_profile', {
      p_display_name: name,
      p_adult_declared: true,
      p_terms_version: '1',
      p_privacy_version: '1',
    });
  return { email, password, secret, userId: data.user.id, client };
}

/** Cuenta del equipo de GymBrOS con rol superadmin (no tiene pantalla de alta: va con la secret key). */
export async function createSuperadmin(options: { profile?: boolean } = {}) {
  const staff = await createAccount('Admin E2E', options);
  const { error } = await service().from('platform_staff').insert({ user_id: staff.userId, role: 'superadmin' });
  if (error) throw error;
  // El caso del dueño es un superadmin sin perfil: si la opción dejara de saltearlo, que el test lo diga.
  if (options.profile === false) {
    const { data } = await service().from('profiles').select('user_id').eq('user_id', staff.userId);
    if (data?.length) throw new Error('createSuperadmin: la cuenta quedó con perfil');
  }
  return staff;
}

/** Token del Cloudflare Access falso (e2e/cf-access-falso.mjs): la Admin lo espera en `cf-access-jwt-assertion`. */
export const accessToken = () => fetch('http://127.0.0.1:3999/token').then((r) => r.text());

/**
 * Autenticador virtual de Chromium (CDP) para las llaves de acceso: aprueba solo la presencia y la huella o el PIN.
 * Vive en la página: sigue al navegar entre la App y la Admin, pero una página nueva arranca sin llaves.
 */
export async function virtualAuthenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

export async function rpc<T = unknown>(
  client: SupabaseClient,
  name: string,
  args: Record<string, unknown>,
): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error) throw new Error(`${name}: ${error.message}`);
  return data as T;
}

/**
 * Dueño con gimnasio y un plan mensual de $30.000, armado por RPC. create_gym arranca en Free; por defecto se
 * pasa a Estándar (con la secret key) para que importar, el apto y los aumentos estén incluidos.
 */
export async function createOwnerWithGym(name: string, { plan = 'estandar' }: { plan?: string } = {}) {
  const owner = await createAccount(name);
  const slug = unique('gym');
  const gymId = await rpc<string>(owner.client, 'create_gym', {
    p_name: `Gym ${name}`,
    p_slug: slug,
    p_branch_name: 'Central',
  });
  if (plan !== 'free') {
    const { error } = await service().from('gym_saas_subscriptions').update({ plan_code: plan }).eq('gym_id', gymId);
    if (error) throw new Error(`plan: ${error.message}`);
  }
  const planId = await rpc<string>(owner.client, 'create_gym_plan', {
    p_gym_id: gymId,
    p_name: 'Mensual',
    p_description: null,
    p_period_unit: 'month',
    p_period_count: 1,
    p_billing_anchor: 'start_date',
    p_fixed_day: null,
    p_amount: 30000,
    // Como la app: el primer precio rige desde 3 meses atrás (90 días entra siempre en esa ventana).
    p_valid_from: new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10),
  });
  return { ...owner, gymId, slug, planId };
}

/** Login por la pantalla de la app, con el segundo factor si la cuenta lo tiene. */
export async function signInApp(page: Page, account: Pick<Account, 'email' | 'password' | 'secret'>, next = '') {
  await page.goto(`${APP}/login${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  await page.locator('input[name=email]').fill(account.email);
  await page.locator('input[name=password]').fill(account.password);
  await page.locator('input[name=password]').press('Enter');
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  // La URL puede pasar por el destino antes de que el servidor la mande al MFA: se espera a que se asiente.
  await page.waitForLoadState('networkidle');
  if (account.secret && new URL(page.url()).pathname === '/seguridad/mfa') {
    await page.locator('input[name=code]').fill(await totpCode(account.secret));
    await page.getByRole('button', { name: 'Verificar' }).click();
    await page.waitForURL((url) => url.pathname !== '/seguridad/mfa');
  }
}

/** Sin violaciones serias ni críticas de axe (WCAG 2.1 A y AA), T53. */
export async function expectAccessible(page: Page, label: string) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .flatMap((v) =>
      v.nodes
        .slice(0, 5)
        .map((n) => `${v.id} (${v.impact}): ${n.html.slice(0, 160)} → ${n.failureSummary?.split('\n').at(-1)?.trim()}`),
    );
  expect(serious, `axe en ${label}`).toEqual([]);
}

export { randomUUID };
