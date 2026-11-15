import { describe, expect, it } from 'vitest';
import {
  BODY_DEFAULTS,
  BODY_LABELS,
  BODY_LIMITS,
  BODY_SHAPE_NEUTRAL,
  BODY_ZONES,
  BODY_ZONE_LABELS,
  bodyMeasurementInputSchema,
  bodyMeasuresSchema,
  bodyReminderMonthsSchema,
  bodySexSchema,
  bodyShapeLevelLabel,
  bodyShapeSchema,
  decodeBodyPayload,
  encodeBodyPayload,
  isNeutralBodyShape,
  type BodyShape,
} from './body';

const male = BODY_DEFAULTS.male;
const neutral = BODY_SHAPE_NEUTRAL;
// Una forma con las ocho posiciones distintas de 0 y las dos puntas del rango.
const shaped: BodyShape = {
  chest: { muscle: 2, fat: -1 },
  abdomen: { muscle: -1, fat: 2 },
  arms: { muscle: 1, fat: -2 },
  legs: { muscle: -2, fat: 1 },
};
// La que más ocupa en el JSON: los ocho niveles con signo.
const widestShape = Object.fromEntries(BODY_ZONES.map((zone) => [zone, { muscle: -2, fat: -2 }])) as BodyShape;

describe('bodyMeasuresSchema', () => {
  it('acepta las medidas por defecto de las dos figuras', () => {
    expect(bodyMeasuresSchema.parse(BODY_DEFAULTS.male)).toEqual(BODY_DEFAULTS.male);
    expect(bodyMeasuresSchema.parse(BODY_DEFAULTS.female)).toEqual(BODY_DEFAULTS.female);
  });

  it('acepta los dos bordes de cada medida', () => {
    for (const key of Object.keys(BODY_LIMITS) as (keyof typeof BODY_LIMITS)[]) {
      expect(bodyMeasuresSchema.safeParse({ ...male, [key]: BODY_LIMITS[key].min }).success).toBe(true);
      expect(bodyMeasuresSchema.safeParse({ ...male, [key]: BODY_LIMITS[key].max }).success).toBe(true);
    }
  });

  it.each([119.5, 230.5])('rechaza una altura de %s cm y lo explica con voseo', (height) => {
    const result = bodyMeasuresSchema.safeParse({ ...male, height });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Revisá la altura: entre 120 y 230 cm.');
  });

  it('el peso se explica en kilos', () => {
    const result = bodyMeasuresSchema.safeParse({ ...male, weight: 29.9 });
    expect(result.error?.issues[0]?.message).toBe('Revisá el peso: entre 30 y 300 kg.');
  });

  it('acepta un decimal (72.3 * 10 no da un entero exacto) y rechaza dos', () => {
    expect(bodyMeasuresSchema.safeParse({ ...male, waist: 72.3 }).success).toBe(true);
    const result = bodyMeasuresSchema.safeParse({ ...male, weight: 78.55 });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Revisá el peso: usá un solo decimal.');
  });

  it('la tolerancia del decimal no deja pasar siete u ocho decimales', () => {
    expect(bodyMeasuresSchema.safeParse({ ...male, weight: 78.50000001 }).success).toBe(false);
    expect(bodyMeasuresSchema.safeParse({ ...male, height: 175.0000001 }).success).toBe(false);
  });

  it('acepta todos los pesos de un decimal, de 30 a 300 kg', () => {
    const rejected: number[] = [];
    for (let tenths = 300; tenths <= 3000; tenths++) {
      if (!bodyMeasuresSchema.safeParse({ ...male, weight: tenths / 10 }).success) rejected.push(tenths / 10);
    }
    expect(rejected).toEqual([]);
  });

  it.each([NaN, Infinity, -Infinity, '175', null, undefined])('rechaza %s como altura', (height) => {
    expect(bodyMeasuresSchema.safeParse({ ...male, height }).success).toBe(false);
  });

  it('rechaza si falta una medida', () => {
    const { back: _back, ...rest } = male;
    expect(bodyMeasuresSchema.safeParse(rest).success).toBe(false);
  });
});

describe('bodyMeasurementInputSchema', () => {
  it('la nota y la fecha son opcionales; la nota se recorta', () => {
    expect(bodyMeasurementInputSchema.parse(male)).toEqual({ ...male, shape: neutral });
    expect(bodyMeasurementInputSchema.parse({ ...male, note: '  post vacaciones ', measuredOn: '2024-02-29' })).toEqual(
      {
        ...male,
        note: 'post vacaciones',
        measuredOn: '2024-02-29',
        shape: neutral,
      },
    );
  });

  it('la forma es opcional (por defecto la neutra) y, si viene, se valida', () => {
    expect(bodyMeasurementInputSchema.parse({ ...male, shape: shaped }).shape).toEqual(shaped);
    const result = bodyMeasurementInputSchema.safeParse({ ...male, shape: { ...shaped, arms: { muscle: 3, fat: 0 } } });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe(
      'Revisá el músculo de brazos: elegí entre "Mucho menos" y "Mucho más".',
    );
  });

  it('la nota llega hasta 280 caracteres', () => {
    expect(bodyMeasurementInputSchema.safeParse({ ...male, note: 'a'.repeat(280) }).success).toBe(true);
    expect(bodyMeasurementInputSchema.safeParse({ ...male, note: 'a'.repeat(281) }).success).toBe(false);
  });

  it.each([`a${'\u0001'.repeat(278)}b`, 'a\u0000b', 'a\u007fb', 'a\ud83db', 'a\udcaab'])(
    'rechaza una nota con caracteres de control o medios pares sueltos (%j)',
    (note) => {
      const result = bodyMeasurementInputSchema.safeParse({ ...male, note });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(
        'La nota tiene caracteres que no se pueden guardar. Borralos y probá de nuevo.',
      );
    },
  );

  it.each(['renglón 1\nrenglón 2', 'con\r\nenter de Windows', 'con\ttabulación', 'ñandú 💪 "comillas" \\ €'])(
    'acepta una nota normal (%j)',
    (note) => {
      expect(bodyMeasurementInputSchema.safeParse({ ...male, note }).success).toBe(true);
    },
  );

  it('la nota más pesada que acepta, con la forma completa, entra en el cifrado de 2000 que valida la RPC', () => {
    // El cifrado (@gymbros/crypto) es v1:<clave, hasta 16>:<nonce, 16>:<texto en base64url>:<tag, 22>: 60 caracteres
    // fijos como mucho, más 4/3 del texto en claro, que es <user_id>: (37 bytes) y después este JSON.
    const cipherLength = (json: string) => 60 + Math.ceil(((37 + new TextEncoder().encode(json).length) * 4) / 3);
    const widest = { height: 229.5, weight: 299.9, neck: 69.5, chest: 199.5, arm: 69.5, waist: 219.5, back: 199.5 };
    const lengths = ['€'.repeat(280), '"'.repeat(280), '💪'.repeat(140), `${'a\n'.repeat(139)}a`].map((note) => {
      const parsed = bodyMeasurementInputSchema.parse({ ...widest, note, shape: widestShape });
      return cipherLength(encodeBodyPayload(parsed, parsed.note, parsed.shape));
    });
    // El peor caso es la nota de 280 caracteres de 3 bytes: los de 4 bytes cuentan doble para el tope de 280.
    expect(Math.max(...lengths)).toBe(lengths[0]);
    expect(lengths[0]).toBe(1556);
    for (const length of lengths) expect(length).toBeLessThanOrEqual(2000);
  });

  it.each(['2026-02-30', '2026-13-01', '14/11/2026', '2026-11-14T10:00:00Z', ''])(
    'rechaza la fecha "%s"',
    (measuredOn) => {
      expect(bodyMeasurementInputSchema.safeParse({ ...male, measuredOn }).success).toBe(false);
    },
  );
});

describe('sexo y recordatorio', () => {
  it('solo female o male', () => {
    expect(bodySexSchema.safeParse('female').success).toBe(true);
    expect(bodySexSchema.safeParse('male').success).toBe(true);
    expect(bodySexSchema.safeParse('other').success).toBe(false);
  });

  it('el recordatorio es cada 1 o 2 meses', () => {
    expect(bodyReminderMonthsSchema.parse(1)).toBe(1);
    expect(bodyReminderMonthsSchema.parse(2)).toBe(2);
    for (const value of [0, 3, 1.5, '1', null]) expect(bodyReminderMonthsSchema.safeParse(value).success).toBe(false);
  });
});

describe('BODY_LABELS', () => {
  it('nombra la cintura como la nombra la gente', () => {
    expect(BODY_LABELS.waist.label).toBe('Panza');
    expect(BODY_LABELS.weight.unit).toBe('kg');
  });
});

describe('encodeBodyPayload / decodeBodyPayload', () => {
  it('arma el JSON que se cifra, con la versión adelante', () => {
    expect(encodeBodyPayload({ ...male, weight: 78.5 }, 'opcional')).toBe(
      '{"v":1,"height":175,"weight":78.5,"neck":38,"chest":100,"arm":33,"waist":88,"back":118,"note":"opcional"}',
    );
  });

  it('ida y vuelta, con y sin nota', () => {
    expect(decodeBodyPayload(encodeBodyPayload(male, ' con nota '))).toEqual({
      measures: male,
      note: 'con nota',
      shape: neutral,
    });
    expect(decodeBodyPayload(encodeBodyPayload(BODY_DEFAULTS.female))).toEqual({
      measures: BODY_DEFAULTS.female,
      note: null,
      shape: neutral,
    });
    expect(decodeBodyPayload(encodeBodyPayload(male, '   '))).toEqual({ measures: male, note: null, shape: neutral });
  });

  it('ida y vuelta con forma: va al final del JSON, con las cuatro zonas en orden', () => {
    expect(encodeBodyPayload(male, 'opcional', shaped)).toBe(
      '{"v":1,"height":175,"weight":78,"neck":38,"chest":100,"arm":33,"waist":88,"back":118,"note":"opcional",' +
        '"shape":{"chest":{"muscle":2,"fat":-1},"abdomen":{"muscle":-1,"fat":2},' +
        '"arms":{"muscle":1,"fat":-2},"legs":{"muscle":-2,"fat":1}}}',
    );
    expect(decodeBodyPayload(encodeBodyPayload(male, 'opcional', shaped))).toEqual({
      measures: male,
      note: 'opcional',
      shape: shaped,
    });
    expect(decodeBodyPayload(encodeBodyPayload(male, null, shaped))).toEqual({
      measures: male,
      note: null,
      shape: shaped,
    });
    // Un solo ajuste distinto de 0 alcanza para que se guarde la forma entera.
    const one = { ...neutral, legs: { muscle: 0, fat: 1 } };
    expect(decodeBodyPayload(encodeBodyPayload(male, null, one))?.shape).toEqual(one);
  });

  it('la forma neutra no se escribe: el JSON queda igual que el de una medición de antes', () => {
    expect(encodeBodyPayload(male, 'nota', neutral)).toBe(encodeBodyPayload(male, 'nota'));
    expect(encodeBodyPayload(male, null, structuredClone(neutral))).toBe(encodeBodyPayload(male));
    expect(encodeBodyPayload(male, null, null)).not.toContain('shape');
  });

  it('de la forma guarda solo las cuatro zonas y sus dos niveles', () => {
    const extra = { ...shaped, head: { muscle: 1, fat: 1 }, arms: { ...shaped.arms, bone: 2 } };
    expect(encodeBodyPayload(male, null, extra)).toBe(encodeBodyPayload(male, null, shaped));
  });

  it('una medición guardada antes de que existiera la forma se sigue leyendo', () => {
    const old =
      '{"v":1,"height":175,"weight":78.5,"neck":38,"chest":100,"arm":33,"waist":88,"back":118,"note":"vieja"}';
    expect(decodeBodyPayload(old)).toEqual({ measures: { ...male, weight: 78.5 }, note: 'vieja', shape: neutral });
  });

  it.each([
    ['un nivel de 3', { ...shaped, chest: { muscle: 3, fat: 0 } }],
    ['un nivel de -3', { ...shaped, legs: { muscle: 0, fat: -3 } }],
    ['un nivel con decimales', { ...shaped, arms: { muscle: 1.5, fat: 0 } }],
    ['un nivel como texto', { ...shaped, arms: { muscle: '1', fat: 0 } }],
    ['un nivel null', { ...shaped, arms: { muscle: null, fat: 0 } }],
    ['una zona sin un nivel', { ...shaped, abdomen: { muscle: 1 } }],
    ['una zona con un nivel de más', { ...shaped, abdomen: { muscle: 1, fat: 0, bone: 1 } }],
    ['una zona null', { ...shaped, abdomen: null }],
    ['una zona faltante', { chest: shaped.chest, abdomen: shaped.abdomen, arms: shaped.arms }],
    ['una zona de más', { ...shaped, head: { muscle: 1, fat: 1 } }],
    ['null', null],
    ['un texto', 'mucho'],
    ['un número', 2],
    ['una lista', [shaped]],
    ['un objeto vacío', {}],
  ])('con una forma inválida (%s) la medición se lee igual, con la forma neutra', (_name, shape) => {
    expect(bodyShapeSchema.safeParse(shape).success).toBe(false);
    expect(decodeBodyPayload(JSON.stringify({ v: 1, ...male, note: 'sigue', shape }))).toEqual({
      measures: male,
      note: 'sigue',
      shape: neutral,
    });
  });

  const zeros = '"abdomen":{"muscle":0,"fat":0},"arms":{"muscle":0,"fat":0},"legs":{"muscle":0,"fat":0}';
  it.each([
    `{"__proto__":{"muscle":2,"fat":2},"chest":{"muscle":1,"fat":0},${zeros}}`,
    `{"chest":{"muscle":1,"fat":0,"__proto__":{"polluted":true}},${zeros}}`,
    `{"constructor":{"prototype":{"polluted":true}},"chest":{"muscle":1,"fat":0},${zeros}}`,
    // Sin zonas propias: no puede tomar las de un prototipo.
    `{"__proto__":{"chest":{"muscle":2,"fat":2},${zeros}}}`,
  ])('un "shape" que intenta tocar el prototipo se descarta y no contamina nada (%s)', (shape) => {
    const text = `{"v":1,"height":175,"weight":78,"neck":38,"chest":100,"arm":33,"waist":88,"back":118,"shape":${shape}}`;
    expect(decodeBodyPayload(text)).toEqual({ measures: male, note: null, shape: neutral });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).muscle).toBeUndefined();
  });

  it('no guarda nada más que las siete medidas, aunque le pasen el formulario entero', () => {
    const input = { ...male, measuredOn: '2026-11-14', email: 'no@va.com' };
    expect(encodeBodyPayload(input)).toBe(encodeBodyPayload(male));
  });

  it.each([
    '',
    '{',
    'null',
    '[]',
    '"texto"',
    '{"v":2}',
    JSON.stringify({ v: 2, ...male }),
    JSON.stringify({ ...male }),
    JSON.stringify({ v: 1, ...male, height: 500 }),
    JSON.stringify({ v: 1, ...male, weight: '78' }),
    JSON.stringify({ v: 1, ...male, note: 'a'.repeat(281) }),
  ])('devuelve null y no lanza con %s', (text) => {
    expect(decodeBodyPayload(text)).toBeNull();
  });
});

describe('forma del maniquí', () => {
  it('cuatro zonas, con el nombre que ve la persona', () => {
    expect(BODY_ZONES).toEqual(['chest', 'abdomen', 'arms', 'legs']);
    expect(BODY_ZONES.map((zone) => BODY_ZONE_LABELS[zone])).toEqual(['Pecho', 'Abdomen', 'Brazos', 'Piernas']);
  });

  it('nombra los cinco niveles; fuera de rango es "Normal"', () => {
    expect([-2, -1, 0, 1, 2].map(bodyShapeLevelLabel)).toEqual(['Mucho menos', 'Menos', 'Normal', 'Más', 'Mucho más']);
    for (const n of [-3, 3, 1.5, NaN, Infinity]) expect(bodyShapeLevelLabel(n)).toBe('Normal');
  });

  it('la neutra es todo 0 y no se puede mutar', () => {
    expect(neutral).toEqual({
      chest: { muscle: 0, fat: 0 },
      abdomen: { muscle: 0, fat: 0 },
      arms: { muscle: 0, fat: 0 },
      legs: { muscle: 0, fat: 0 },
    });
    expect(() => (neutral.arms.muscle = 2)).toThrow(TypeError);
    expect(() => (neutral.arms = { muscle: 2, fat: 2 })).toThrow(TypeError);
    expect(isNeutralBodyShape(neutral)).toBe(true);
  });

  it('isNeutralBodyShape: basta un ajuste distinto de 0', () => {
    expect(isNeutralBodyShape(structuredClone(neutral))).toBe(true);
    expect(isNeutralBodyShape(shaped)).toBe(false);
    for (const zone of BODY_ZONES) {
      expect(isNeutralBodyShape({ ...neutral, [zone]: { muscle: 0, fat: -1 } })).toBe(false);
      expect(isNeutralBodyShape({ ...neutral, [zone]: { muscle: 1, fat: 0 } })).toBe(false);
    }
  });

  it('acepta los enteros de -2 a 2 en las ocho posiciones', () => {
    expect(bodyShapeSchema.parse(neutral)).toEqual(neutral);
    expect(bodyShapeSchema.parse(shaped)).toEqual(shaped);
    for (const zone of BODY_ZONES) {
      for (const level of [-2, -1, 0, 1, 2]) {
        expect(bodyShapeSchema.safeParse({ ...neutral, [zone]: { muscle: level, fat: 0 } }).success).toBe(true);
        expect(bodyShapeSchema.safeParse({ ...neutral, [zone]: { muscle: 0, fat: level } }).success).toBe(true);
      }
    }
  });

  it.each([-3, 3, 1.5, '1', NaN, null])('rechaza %s en cualquier posición y lo explica con voseo', (level) => {
    for (const zone of BODY_ZONES) {
      const name = BODY_ZONE_LABELS[zone].toLowerCase();
      const muscle = bodyShapeSchema.safeParse({ ...neutral, [zone]: { muscle: level, fat: 0 } });
      expect(muscle.error?.issues[0]?.message).toBe(
        `Revisá el músculo de ${name}: elegí entre "Mucho menos" y "Mucho más".`,
      );
      const fat = bodyShapeSchema.safeParse({ ...neutral, [zone]: { muscle: 0, fat: level } });
      expect(fat.error?.issues[0]?.message).toBe(
        `Revisá la grasa de ${name}: elegí entre "Mucho menos" y "Mucho más".`,
      );
    }
  });
});
