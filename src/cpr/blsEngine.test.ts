import { describe, expect, it } from 'vitest';
import { BlsEngine, parseSpeech } from './blsEngine';
import type { CprSnapshot } from './compressionAnalyzer';

const snap = (o: Partial<CprSnapshot>): CprSnapshot => ({
  tracking: true, compressionCount: 0, rate: 110, depthCm: 5.5, handsOk: true, handOffsetCm: 2, armsOk: true,
  elbowAngle: 175, shouldersOk: true, recoilOk: true, msSinceLastCompression: 300, compressing: true, ...o,
});

function toCompressions(e: BlsEngine) {
  e.start(0);
  e.answer('framing_ok', 1000);
  e.answer('no_response', 5000);
  return e.answer('not_breathing', 12000);
}

describe('BlsEngine', () => {
  it('empieza la llamada valorando la consciencia', () => {
    const e = new BlsEngine();
    expect(e.start(0)).toEqual([]);
    const u = e.answer('framing_ok', 1000);
    expect(e.phase).toBe('responsiveness');
    expect(u[0].text).toMatch(/responde/i);
    expect(e.answer('no_response', 3000).map((x) => x.text).join(' ')).toMatch(/respira/i);
  });

  it('sigue la secuencia SVB hasta las compresiones', () => {
    const e = new BlsEngine();
    const u = toCompressions(e);
    expect(e.phase).toBe('compressions');
    expect(u[0].text).toMatch(/parada/);
    expect(e.events.some((x) => x.type === 'call_emergency')).toBe(true);
  });

  it('termina si la víctima responde o respira', () => {
    const a = new BlsEngine();
    a.start(0); a.answer('framing_ok', 1); a.answer('responds', 3);
    expect(a.phase).toBe('responsive_end');
    const b = new BlsEngine();
    b.start(0); b.answer('framing_ok', 1); b.answer('no_response', 3); b.answer('breathing_normal', 4);
    expect(b.phase).toBe('breathing_end');
  });

  it('corrige la frecuencia lenta y no repite la corrección enseguida', () => {
    const e = new BlsEngine();
    toCompressions(e);
    const u1 = e.tick(20000, snap({ rate: 85, compressionCount: 20 }), true, false);
    expect(u1.map((x) => x.key)).toContain('slow');
    const u2 = e.tick(21000, snap({ rate: 85, compressionCount: 22 }), true, false);
    expect(u2.length).toBe(0);
  });

  it('prioriza la pausa sobre el resto', () => {
    const e = new BlsEngine();
    toCompressions(e);
    const u = e.tick(25000, snap({ compressing: false, msSinceLastCompression: 4000, rate: null, depthCm: null }), true, false);
    expect(u[0].key).toBe('pause');
    expect(u[0].urgent).toBe(true);
    // No se repite enseguida
    expect(e.tick(29000, snap({ compressing: false, msSinceLastCompression: 8000, rate: null, depthCm: null }), true, false)).toEqual([]);
    expect(e.tick(38000, snap({ compressing: false, msSinceLastCompression: 17000, rate: null, depthCm: null }), true, false)[0].key).toBe('pause');
    // Sin ver al reanimador no dice "no pares"
    const f = new BlsEngine();
    toCompressions(f);
    expect(f.tick(25000, snap({ tracking: false, compressing: false, msSinceLastCompression: null }), true, false)[0].key).toBe('noTracking');
  });

  it('felicita cuando la calidad es buena', () => {
    const e = new BlsEngine();
    toCompressions(e);
    const u = e.tick(40000, snap({ compressionCount: 40 }), true, false);
    expect(u[0].key).toMatch(/^praise/);
  });

  it('pide ventilaciones cada 30 compresiones en modo 30:2', () => {
    const e = new BlsEngine('cpr_30_2');
    toCompressions(e);
    const u = e.tick(30000, snap({ compressionCount: 30 }), true, false);
    expect(e.phase).toBe('ventilations');
    expect(u[0].key).toBe('ventilations');
  });

  it('insiste en la valoración si el verificador no la ve', () => {
    const e = new BlsEngine();
    e.start(0); e.answer('framing_ok', 1);
    const u = e.tick(9000, null, true, true);
    expect(u[0].key).toBe('responsiveness_demo');
    e.observe({ stimulating: true }, 9500);
    e.answer('no_response', 10000);
    const a = e.events.find((x) => x.type === 'assessment');
    expect(a?.data?.observed).toBe(true);
  });
});

describe('sin botones', () => {
  it('no cuenta la espera mientras la operadora habla y actúa si nadie contesta', () => {
    const e = new BlsEngine();
    e.start(0); e.answer('framing_ok', 0);
    expect(e.tick(30000, null, true, false, true)).toEqual([]); // hablando
    let t = 30000;
    for (let i = 0; i < 1; i++) { t += 16000; expect(e.tick(t, null, true, false)[0].key).toBe('reprompt'); }
    t += 16000;
    const u = e.tick(t, null, true, false);
    expect(e.phase).toBe('airway_breathing');
    expect(u[0].key).toBe('airway');
    expect(e.events.some((x) => x.type === 'no_answer_assumed')).toBe(true);
  });
});

describe('parseSpeech', () => {
  it('interpreta las respuestas habituales', () => {
    expect(parseSpeech('No responde', 'responsiveness')).toBe('no_response');
    expect(parseSpeech('sí, responde', 'responsiveness')).toBe('responds');
    expect(parseSpeech('no respira', 'airway_breathing')).toBe('not_breathing');
    expect(parseSpeech('está respirando', 'airway_breathing')).toBe('breathing_normal');
    expect(parseSpeech('no sé', 'airway_breathing')).toBe('not_breathing');
    expect(parseSpeech('ha llegado el DEA', 'compressions')).toBe('aed_arrived');
    expect(parseSpeech('buena idea', 'compressions')).toBe(null);
    expect(parseSpeech('No', 'responsiveness')).toBe('no_response');
    expect(parseSpeech('sí', 'responsiveness')).toBe('responds');
    expect(parseSpeech('no.', 'airway_breathing')).toBe('not_breathing');
    expect(parseSpeech('Sí, sí respira', 'airway_breathing')).toBe('breathing_normal');
    expect(parseSpeech('nada, no hace nada', 'responsiveness')).toBe('no_response');
    expect(parseSpeech('ya está el desfibrilador', 'compressions')).toBe('aed_arrived');
    expect(parseSpeech('respira de forma rara', 'airway_breathing')).toBe('not_breathing');
    expect(parseSpeech('da bocanadas', 'airway_breathing')).toBe('not_breathing');
    expect(parseSpeech('respira anormal', 'airway_breathing')).toBe('not_breathing');
    expect(parseSpeech('con normalidad', 'airway_breathing')).toBe('breathing_normal');
    expect(parseSpeech('respira normal', 'airway_breathing')).toBe('breathing_normal');
    expect(parseSpeech('No, no respira', 'airway_breathing')).toBe('not_breathing');
    expect(parseSpeech('no respira', 'airway_breathing')).toBe('not_breathing');
    expect(parseSpeech('respira raro', 'airway_breathing')).toBe('not_breathing');
    expect(parseSpeech('boquea', 'airway_breathing')).toBe('not_breathing');
    expect(parseSpeech('No, no responde', 'responsiveness')).toBe('no_response');
    expect(parseSpeech('sí, sí que responde', 'responsiveness')).toBe('responds');
  });
});

describe('catálogo de frases', () => {
  it('todas las frases que dice el motor están en el catálogo con id único', async () => {
    const { PHRASES } = await import('./blsEngine');
    const ids = PHRASES.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    const e = new BlsEngine('cpr_30_2');
    const said = [...e.answer('framing_ok', 0)];
    said.push(...e.answer('no_response', 1), ...e.answer('not_breathing', 2));
    for (const u of said) expect(PHRASES.find((p) => p.id === u.key)?.text).toBe(u.text);
  });
});

describe('valoración', () => {
  it('no salta a compresiones por el movimiento de estimular los hombros', () => {
    const e = new BlsEngine();
    e.start(0); e.answer('framing_ok', 0);
    const u = e.tick(3000, snap({ compressionCount: 8, compressing: true }), true, false);
    expect(e.phase).toBe('responsiveness');
    expect(u.length).toBe(0);
    e.answer('responds', 4000);
    expect(e.phase).toBe('responsive_end');
    expect(e.tick(6000, snap({ compressionCount: 20, rate: 80 }), true, false)).toEqual([]);
  });
});
