import { describe, expect, it } from 'vitest';
import { MAX_SUGGESTIONS, nameTokens, rankSuggestions } from './suggestions';

const m = (id: string, display_name = id) => ({ id, display_name });

describe('nameTokens', () => {
  it('saca signos que romperían el filtro y palabras de una letra', () => {
    expect(nameTokens('  María  José, (Pérez) %_ y ')).toEqual(['maría', 'josé', 'pérez']);
  });

  it('no repite y se queda con cuatro palabras', () => {
    expect(nameTokens('ana ana bo cu de ef gh')).toEqual(['ana', 'bo', 'cu', 'de']);
  });
});

describe('rankSuggestions', () => {
  it('pone primero el teléfono, después el nombre y al final el resto, sin duplicados', () => {
    const out = rankSuggestions([m('p')], [m('n'), m('p')], [m('a'), m('n'), m('p')]);
    expect(out.map((s) => [s.gym_member_id, s.same_phone])).toEqual([
      ['p', true],
      ['n', false],
      ['a', false],
    ]);
  });

  it('corta en el tope', () => {
    const rest = Array.from({ length: MAX_SUGGESTIONS + 10 }, (_, i) => m(`r${i}`));
    expect(rankSuggestions([m('p')], [], rest)).toHaveLength(MAX_SUGGESTIONS);
  });
});
