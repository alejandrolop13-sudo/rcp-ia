import { describe, expect, it } from 'vitest';
import { CompressionAnalyzer, LM, type Pt } from './compressionAnalyzer';

/** Reanimador sintético en vista lateral: brazos verticales, muñecas oscilando. */
function frame(t: number, opts: { rate: number; ampPx: number; forearmPx?: number; noise?: number; elbowBend?: number }): Pt[] {
  const fa = opts.forearmPx ?? 100;
  const f = opts.rate / 60;
  const phase = (t / 1000) * f;
  const dy = (opts.ampPx / 2) * (1 - Math.cos(2 * Math.PI * phase)) + (opts.noise ? (Math.sin(t * 0.37) * opts.noise) : 0);
  const pts: Pt[] = Array.from({ length: 33 }, () => ({ x: 0, y: 0, v: 0 }));
  const wy = 400 + dy;
  const ex = 300 + (opts.elbowBend ?? 0);
  for (const [s, e, w] of [[LM.lShoulder, LM.lElbow, LM.lWrist], [LM.rShoulder, LM.rElbow, LM.rWrist]]) {
    pts[w] = { x: 300, y: wy, v: 0.99 };
    pts[e] = { x: ex, y: wy - fa, v: 0.99 };
    pts[s] = { x: 300, y: wy - 2 * fa, v: 0.99 };
  }
  return pts;
}

function run(a: CompressionAnalyzer, seconds: number, opts: Parameters<typeof frame>[1], fps = 30) {
  for (let i = 0; i <= seconds * fps; i++) {
    const t = (i * 1000) / fps;
    a.update(t, frame(t, opts));
  }
  return (seconds * 1000);
}

describe('CompressionAnalyzer', () => {
  it('mide la frecuencia y la profundidad con calibración del maniquí', () => {
    const a = new CompressionAnalyzer();
    a.pxPerCm = 10; // 10 px = 1 cm
    const end = run(a, 10, { rate: 110, ampPx: 55 });
    const s = a.snapshot(end);
    expect(s.compressionCount).toBeGreaterThanOrEqual(17);
    expect(s.compressionCount).toBeLessThanOrEqual(19);
    expect(s.rate!).toBeGreaterThan(104);
    expect(s.rate!).toBeLessThan(116);
    expect(s.depthCm!).toBeGreaterThan(4.8);
    expect(s.depthCm!).toBeLessThan(5.8);
    expect(s.armsOk).toBe(true);
    expect(a.scaleSource).toBe('manikin');
  });

  it('usa el antebrazo como regla si no hay calibración', () => {
    const a = new CompressionAnalyzer(26);
    const end = run(a, 8, { rate: 100, ampPx: 20, forearmPx: 100 }); // 20 px = 5.2 cm
    const s = a.snapshot(end);
    expect(s.depthCm!).toBeGreaterThan(4.5);
    expect(s.depthCm!).toBeLessThan(5.6);
  });

  it('detecta frecuencia lenta y compresiones superficiales', () => {
    const a = new CompressionAnalyzer();
    a.pxPerCm = 10;
    const end = run(a, 10, { rate: 80, ampPx: 30 });
    const s = a.snapshot(end);
    expect(s.rate!).toBeLessThan(90);
    expect(s.depthCm!).toBeLessThan(3.5);
  });

  it('tolera ruido de la pose sin contar compresiones falsas', () => {
    const a = new CompressionAnalyzer();
    a.pxPerCm = 10;
    const end = run(a, 10, { rate: 110, ampPx: 55, noise: 2 });
    expect(a.snapshot(end).compressionCount).toBeLessThanOrEqual(19);
    const b = new CompressionAnalyzer();
    b.pxPerCm = 10;
    run(b, 5, { rate: 110, ampPx: 0, noise: 2 });
    expect(b.snapshot().compressionCount).toBe(0);
  });

  it('detecta una pausa y los brazos flexionados', () => {
    const a = new CompressionAnalyzer();
    a.pxPerCm = 10;
    run(a, 5, { rate: 110, ampPx: 55, elbowBend: 60 });
    const s = a.snapshot(5000 + 3000);
    expect(s.compressing).toBe(false);
    expect(s.msSinceLastCompression!).toBeGreaterThan(2000);
    expect(s.armsOk).toBe(false);
  });

  it('valora la posición de las manos respecto al centro del pecho', () => {
    const a = new CompressionAnalyzer();
    a.pxPerCm = 10;
    a.chestMarker = { x: 300, y: 420 };
    run(a, 3, { rate: 110, ampPx: 55 });
    expect(a.snapshot().handsOk).toBe(true);
    a.chestMarker = { x: 420, y: 420 }; // 12 cm al lado
    run(a, 1, { rate: 110, ampPx: 55 });
    expect(a.snapshot().handsOk).toBe(false);
  });
});
