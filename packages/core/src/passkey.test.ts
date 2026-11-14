import { describe, expect, it } from 'vitest';
import { passkeyRegisterSchema, passkeyVerifySchema } from './schemas/auth';

const credential = {
  id: 'dGVzdC1jcmVk',
  rawId: 'dGVzdC1jcmVk',
  type: 'public-key',
  response: { clientDataJSON: 'eyJ0eXBlIjoid2ViYXV0aG4uZ2V0In0', authenticatorData: 'AAEC', signature: 'MEUC_-8' },
  clientExtensionResults: {},
};
const body = { challengeId: '11111111-1111-4111-8111-111111111111', credential };
const withCredential = (patch: object) => ({ ...body, credential: { ...credential, ...patch } });
const withResponse = (patch: object) => withCredential({ response: { ...credential.response, ...patch } });

describe('passkeyVerifySchema', () => {
  it('acepta la respuesta de una llave, con o sin los campos opcionales', () => {
    expect(passkeyVerifySchema.safeParse(body).success).toBe(true);
    const full = withCredential({
      authenticatorAttachment: 'platform',
      clientExtensionResults: { appid: false },
      response: { ...credential.response, userHandle: 'dXNlcg' },
    });
    expect(passkeyVerifySchema.parse(full)).toEqual(full);
  });

  it('descarta los campos que no son del estándar y completa las extensiones vacías', () => {
    const { clientExtensionResults: _omitted, ...bare } = credential;
    const parsed = passkeyVerifySchema.parse({ ...body, extra: 1, credential: { ...bare, extra: 1 } });
    expect(parsed).toEqual(body);
  });

  it.each([
    ['sin challengeId', { credential }],
    ['challengeId que no es uuid', { ...body, challengeId: 'abc' }],
    ['sin credential', { challengeId: body.challengeId }],
    ['type distinto', withCredential({ type: 'password' })],
    ['id que no es base64url', withCredential({ id: 'a+b/c=' })],
    ['id vacío', withCredential({ id: '' })],
    ['id larguísimo', withCredential({ id: 'a'.repeat(1401) })],
    ['sin firma', withResponse({ signature: undefined })],
    ['firma larguísima', withResponse({ signature: 'a'.repeat(4097) })],
    ['userHandle nulo', withResponse({ userHandle: null })],
    ['attachment inventado', withCredential({ authenticatorAttachment: 'usb' })],
    ['extensiones que no son un objeto', withCredential({ clientExtensionResults: 'x' })],
    ['extensiones enormes', withCredential({ clientExtensionResults: { prf: 'a'.repeat(2048) } })],
    // JSON.stringify tira con un BigInt (llega así por una Server Action): se rechaza, no explota.
    ['extensiones con un BigInt', withCredential({ clientExtensionResults: { prf: 1n } })],
  ])('rechaza: %s', (_name, input) => {
    expect(passkeyVerifySchema.safeParse(input).success).toBe(false);
  });
});

describe('passkeyRegisterSchema', () => {
  const created = {
    id: credential.id,
    rawId: credential.rawId,
    type: 'public-key',
    response: { clientDataJSON: 'eyJ0eXBlIjoid2ViYXV0aG4uY3JlYXRlIn0', attestationObject: 'o2NmbXRkbm9uZQ' },
    clientExtensionResults: {},
  };
  const input = { challengeId: body.challengeId, credential: created, name: '' };
  const patched = (patch: object) => ({ ...input, credential: { ...created, ...patch } });
  const patchedResponse = (patch: object) => patched({ response: { ...created.response, ...patch } });

  it('acepta la llave recién creada, con o sin los campos opcionales, y recorta el nombre', () => {
    expect(passkeyRegisterSchema.parse({ ...input, name: '  Mi compu  ' })).toEqual({ ...input, name: 'Mi compu' });
    const full = patched({
      authenticatorAttachment: 'platform',
      clientExtensionResults: { credProps: { rk: true } },
      response: {
        ...created.response,
        // "wifi" no existe hoy: un transporte que el estándar sume mañana tiene que pasar.
        transports: ['internal', 'hybrid', 'wifi'],
        publicKeyAlgorithm: -7,
        publicKey: 'MFkw',
        authenticatorData: 'AAEC',
      },
    });
    expect(passkeyRegisterSchema.parse(full)).toEqual(full);
  });

  it('descarta los campos que no son del estándar', () => {
    const parsed = passkeyRegisterSchema.parse({ ...input, extra: 1, credential: { ...created, extra: 1 } });
    expect(parsed).toEqual(input);
  });

  it.each([
    ['challengeId que no es uuid', { ...input, challengeId: 'abc' }],
    ['sin credential', { challengeId: input.challengeId, name: '' }],
    ['sin nombre', { challengeId: input.challengeId, credential: created }],
    ['nombre de más de 60', { ...input, name: 'a'.repeat(61) }],
    ['type distinto', patched({ type: 'password' })],
    ['id que no es base64url', patched({ id: 'a+b/c=' })],
    ['sin attestationObject', patchedResponse({ attestationObject: undefined })],
    ['attestationObject larguísimo', patchedResponse({ attestationObject: 'a'.repeat(16385) })],
    ['transporte vacío', patchedResponse({ transports: [''] })],
    ['transporte larguísimo', patchedResponse({ transports: ['a'.repeat(33)] })],
    ['más de 8 transportes', patchedResponse({ transports: Array(9).fill('usb') })],
    ['algoritmo que no es un entero', patchedResponse({ publicKeyAlgorithm: '-7' })],
    ['clave pública que no es base64url', patchedResponse({ publicKey: 'a+b' })],
    ['attachment inventado', patched({ authenticatorAttachment: 'usb' })],
    ['extensiones enormes', patched({ clientExtensionResults: { prf: 'a'.repeat(2048) } })],
    ['extensiones con un BigInt', patched({ clientExtensionResults: { prf: 1n } })],
  ])('rechaza: %s', (_name, value) => {
    expect(passkeyRegisterSchema.safeParse(value).success).toBe(false);
  });
});
