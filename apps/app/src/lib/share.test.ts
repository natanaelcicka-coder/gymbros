import { describe, expect, it } from 'vitest';
import { isLinkToken, joinShareText, whatsappShareUrl } from './share';

describe('share', () => {
  it('arma el link de WhatsApp sin número y con el texto escapado', () => {
    const text = joinShareText('Gym & Fit', 'https://app.gymbros.com.ar/j/abc');
    expect(text).toBe('Sumate a Gym & Fit en GymBrOS: https://app.gymbros.com.ar/j/abc');
    expect(whatsappShareUrl(text)).toBe(
      'https://wa.me/?text=Sumate%20a%20Gym%20%26%20Fit%20en%20GymBrOS%3A%20https%3A%2F%2Fapp.gymbros.com.ar%2Fj%2Fabc',
    );
  });

  it('solo acepta tokens con la forma de private.new_token', () => {
    expect(isLinkToken('a'.repeat(64))).toBe(true);
    expect(isLinkToken('A'.repeat(64))).toBe(false);
    expect(isLinkToken('a'.repeat(63))).toBe(false);
    expect(isLinkToken('../etc')).toBe(false);
  });
});
