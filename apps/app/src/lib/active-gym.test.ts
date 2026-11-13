import { describe, expect, it } from 'vitest';
import { pickActiveGym } from './active-gym';

const gyms = [{ gym_id: 'a' }, { gym_id: 'b' }];

describe('pickActiveGym', () => {
  it('usa la cookie si es uno de sus gimnasios', () => {
    expect(pickActiveGym(gyms, 'b')).toBe(gyms[1]);
  });

  it('con una cookie que no es suya (o de un gimnasio que dejó) usa el primero', () => {
    expect(pickActiveGym(gyms, 'otro')).toBe(gyms[0]);
  });

  it('sin cookie usa el primero', () => {
    expect(pickActiveGym(gyms, undefined)).toBe(gyms[0]);
  });

  it('sin gimnasios devuelve null', () => {
    expect(pickActiveGym([], 'a')).toBeNull();
  });
});
