import { describe, expect, it } from 'vitest';
import { passkeyVerifySchema } from './schemas/auth';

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
  ])('rechaza: %s', (_name, input) => {
    expect(passkeyVerifySchema.safeParse(input).success).toBe(false);
  });
});
