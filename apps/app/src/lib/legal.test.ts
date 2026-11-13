import { describe, expect, it } from 'vitest';
import { PRIVACY_VERSION, TERMS_VERSION, acceptedAtSignup } from './legal';

describe('acceptedAtSignup', () => {
  it('solo cuenta si aceptó las versiones vigentes', () => {
    expect(acceptedAtSignup({ terms_version: TERMS_VERSION, privacy_version: PRIVACY_VERSION })).toBe(true);
    expect(acceptedAtSignup({ terms_version: '2020-01-01', privacy_version: PRIVACY_VERSION })).toBe(false);
    expect(acceptedAtSignup(undefined)).toBe(false);
  });
});
