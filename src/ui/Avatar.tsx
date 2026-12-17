import { useEffect, useRef, useState } from 'react';
import type { Mood } from '../cpr/blsEngine';

/**
 * Operadora virtual: figura animada con auriculares.
 * Mueve la boca mientras habla, parpadea y cambia de expresión según el feedback
 * (contenta = lo haces bien, preocupada = corrige, urgente = no pares).
 */
export function Avatar({ speaking, mood, size = 140 }: { speaking: boolean; mood: Mood; size?: number }) {
  const [mouth, setMouth] = useState(0);
  const [blink, setBlink] = useState(false);
  const raf = useRef(0);

  useEffect(() => {
    if (!speaking) {
      setMouth(0);
      return;
    }
    const t0 = performance.now();
    const loop = (t: number) => {
      const k = (t - t0) / 1000;
      // Movimiento de boca pseudo-silábico
      setMouth(Math.max(0, Math.sin(k * 14) * 0.6 + Math.sin(k * 23) * 0.4));
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
  }, [speaking]);

  useEffect(() => {
    const id = setInterval(() => {
      setBlink(true);
      setTimeout(() => setBlink(false), 140);
    }, 3800);
    return () => clearInterval(id);
  }, []);

  const ring = { neutral: '#3b82f6', happy: '#16a34a', concerned: '#f59e0b', urgent: '#dc2626' }[mood];
  const brow = { neutral: 0, happy: -2, concerned: 3, urgent: 4 }[mood];
  const smile = { neutral: 3, happy: 7, concerned: -1, urgent: -3 }[mood];
  const mo = 2 + mouth * 9;

  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="Operadora virtual" className={speaking ? 'avatar speaking' : 'avatar'}>
      <circle cx="60" cy="60" r="57" fill="#0f172a" stroke={ring} strokeWidth="5" />
      {/* Pelo detrás */}
      <path d="M28 62 C26 30 45 20 60 20 C78 20 95 30 92 64 L92 86 L28 86 Z" fill="#3f2a1d" />
      {/* Cuello y uniforme */}
      <rect x="52" y="78" width="16" height="14" fill="#e8b996" />
      <path d="M22 118 C24 96 40 88 60 88 C80 88 96 96 98 118 Z" fill="#1d4ed8" />
      <path d="M52 88 L60 100 L68 88" fill="#fff" />
      {/* Cara */}
      <ellipse cx="60" cy="58" rx="23" ry="27" fill="#f1c7a5" />
      {/* Flequillo */}
      <path d="M36 50 C40 32 58 28 72 34 C80 38 84 44 84 52 C74 42 56 40 36 50 Z" fill="#3f2a1d" />
      {/* Cejas */}
      <path d={`M45 ${45 + brow} L54 ${45 - brow * 0.3}`} stroke="#3f2a1d" strokeWidth="2.2" strokeLinecap="round" />
      <path d={`M66 ${45 - brow * 0.3} L75 ${45 + brow}`} stroke="#3f2a1d" strokeWidth="2.2" strokeLinecap="round" />
      {/* Ojos */}
      {blink ? (
        <>
          <path d="M45 53 L53 53" stroke="#1f2937" strokeWidth="2" strokeLinecap="round" />
          <path d="M67 53 L75 53" stroke="#1f2937" strokeWidth="2" strokeLinecap="round" />
        </>
      ) : (
        <>
          <ellipse cx="49" cy="53" rx="3.2" ry="3.8" fill="#1f2937" />
          <ellipse cx="71" cy="53" rx="3.2" ry="3.8" fill="#1f2937" />
          <circle cx="50" cy="52" r="1" fill="#fff" />
          <circle cx="72" cy="52" r="1" fill="#fff" />
        </>
      )}
      {/* Boca */}
      {speaking ? (
        <ellipse cx="60" cy="72" rx="6" ry={mo / 2} fill="#9f1239" />
      ) : (
        <path d={`M52 71 Q60 ${71 + smile} 68 71`} stroke="#9f1239" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      )}
      {/* Auriculares con micrófono */}
      <path d="M33 56 C33 26 87 26 87 56" stroke="#111827" strokeWidth="4" fill="none" />
      <rect x="29" y="50" width="8" height="14" rx="3" fill="#111827" />
      <rect x="83" y="50" width="8" height="14" rx="3" fill="#111827" />
      <path d="M35 62 C38 76 46 78 52 76" stroke="#111827" strokeWidth="2.5" fill="none" />
      <circle cx="53" cy="76" r="2.5" fill={speaking ? ring : '#111827'} />
    </svg>
  );
}
