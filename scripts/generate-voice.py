"""
Genera los audios de la operadora con Kokoro (TTS neuronal libre, Apache 2.0), voz española "ef_dora".

Para que suene calmada y se entienda:
  - cada frase se sintetiza por separado y se unen con pausas (PAUSE_MS; más larga antes de una pregunta),
  - las preguntas (terminadas en "?") reciben una entonación interrogativa ascendente al final,
    porque Kokoro las pronuncia como afirmaciones. Se hace con PSOLA de Praat (parselmouth).

Uso:
  pip install kokoro-onnx soundfile praat-parselmouth
  descargar kokoro-v1.0.onnx y voices-v1.0.bin de https://github.com/thewh1teagle/kokoro-onnx/releases
  npx tsx scripts/export-phrases.ts phrases.json
  python scripts/generate-voice.py phrases.json public/voice  (requiere ffmpeg)
"""
import json, os, re, subprocess, sys, tempfile
import numpy as np
import parselmouth
import soundfile as sf
from parselmouth.praat import call
from kokoro_onnx import Kokoro

phrases_path, out_dir = sys.argv[1], sys.argv[2]
model = sys.argv[3] if len(sys.argv) > 3 else "kokoro.onnx"
voices = sys.argv[4] if len(sys.argv) > 4 else "voices.bin"
voice = os.environ.get("VOICE", "ef_dora")
speed = float(os.environ.get("SPEED", "0.82"))  # ritmo pausado y tranquilo
pause_ms = int(os.environ.get("PAUSE_MS", "450"))  # pausa entre frases
question_pause_ms = int(os.environ.get("QUESTION_PAUSE_MS", "650"))  # pausa antes de preguntar
rise = float(os.environ.get("QUESTION_RISE", "1.55"))  # subida de tono al final de la pregunta


def trim(a, thr=0.004):
    idx = np.where(np.abs(a) > thr)[0]
    return a[max(0, idx[0] - 200): idx[-1] + 800] if len(idx) else a


def question_intonation(a, sr, win=0.45):
    """Baja ligeramente en la sílaba tónica final y sube al terminar (pregunta sí/no en español)."""
    snd = parselmouth.Sound(a.astype(np.float64), sr)
    p = snd.to_pitch(time_step=0.01, pitch_floor=75, pitch_ceiling=500)
    ts, f = p.xs(), p.selected_array["frequency"]
    v = f > 0
    if v.sum() < 10:
        return a
    t_end = ts[v][-1]
    t0 = max(ts[v][0], t_end - win)
    ref_sel = v & (ts < t0) & (ts > t0 - 0.4)
    ref = float(np.median(f[ref_sel])) if ref_sel.any() else float(np.median(f[v]))
    man = call(snd, "To Manipulation", 0.01, 75, 500)
    tier = call(man, "Extract pitch tier")
    call(tier, "Remove points between", t0, snd.duration)
    call(tier, "Add point", t0, ref)
    call(tier, "Add point", t0 + win * 0.35, ref * 0.93)
    call(tier, "Add point", t_end, ref * rise)
    call([tier, man], "Replace pitch tier")
    return call(man, "Get resynthesis (overlap-add)").values[0].astype(np.float32)


def sentences(text):
    return [s for s in re.split(r"(?<=[.!?])\s+", text.strip()) if s]


os.makedirs(out_dir, exist_ok=True)
k = Kokoro(model, voices)
manifest = {}
for p in json.load(open(phrases_path, encoding="utf-8")):
    parts, sr = [], 24000
    for i, s in enumerate(sentences(p["text"])):
        a, sr = k.create(s, voice=voice, speed=speed, lang="es")
        a = trim(a)
        if s.endswith("?"):
            a = question_intonation(a, sr)
        if i:
            gap = question_pause_ms if s.endswith("?") or "¿" in s else pause_ms
            parts.append(np.zeros(int(sr * gap / 1000), dtype=np.float32))
        parts.append(a)
    samples = np.concatenate(parts)
    with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
        sf.write(tmp.name, samples, sr)
        out = os.path.join(out_dir, f"{p['id']}.mp3")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", tmp.name, "-ac", "1", "-b:a", "64k", out], check=True)
    manifest[p["id"]] = {"file": f"{p['id']}.mp3", "text": p["text"]}
    print(p["id"], "ok", f"{len(samples) / sr:.1f}s")
json.dump({"voice": voice, "engine": "kokoro-v1.0", "speed": speed, "phrases": manifest},
          open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
