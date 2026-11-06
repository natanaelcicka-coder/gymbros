import { describe, expect, it } from 'vitest';
import { sniffFileKind } from './file-type';

const bytes = (...values: number[]) => new Uint8Array(values);

describe('sniffFileKind', () => {
  it('reconoce PDF, JPEG y PNG', () => {
    expect(sniffFileKind(bytes(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37))).toBe('pdf');
    expect(sniffFileKind(bytes(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10))).toBe('jpeg');
    expect(sniffFileKind(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00))).toBe('png');
  });

  it('acepta un PDF con basura adelante (la spec lo permite)', () => {
    expect(sniffFileKind(bytes(0x00, 0x0a, 0x25, 0x50, 0x44, 0x46, 0x2d))).toBe('pdf');
  });

  it('rechaza un ejecutable renombrado a .pdf', () => {
    expect(sniffFileKind(bytes(0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00))).toBeNull();
  });

  it('rechaza lo que no es PDF, JPEG ni PNG', () => {
    expect(sniffFileKind(new Uint8Array())).toBeNull();
    expect(sniffFileKind(bytes(0x47, 0x49, 0x46, 0x38))).toBeNull();
    expect(sniffFileKind(bytes(0x25, 0x50))).toBeNull();
  });
});
