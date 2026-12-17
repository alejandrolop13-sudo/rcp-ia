import { describe, expect, it } from 'vitest';
import { isEcho } from './listener';

describe('isEcho', () => {
  it('descarta lo que repite la frase de la operadora y acepta la respuesta', () => {
    const op = 'Emergencias. Tócale los hombros y háblale fuerte. ¿Responde?';
    expect(isEcho('responde', op)).toBe(true);
    expect(isEcho('Háblale fuerte, responde', op)).toBe(true);
    expect(isEcho('no', op)).toBe(false);
    expect(isEcho('no responde', op)).toBe(false);
    expect(isEcho('respira normal', '¿Respira normal? Ante la duda, actuamos como en una parada.')).toBe(true);
    expect(isEcho('no', '¿Respira normal? Ante la duda, actuamos como en una parada.')).toBe(false);
  });
});

import { PHRASES } from '../cpr/blsEngine';
describe('frases de la operadora', () => {
  it('las preguntas no contienen "no" (se confundiría con la respuesta)', () => {
    for (const p of PHRASES.filter((x) => x.text.includes('?'))) expect(isEcho('no', p.text)).toBe(false);
  });
});
