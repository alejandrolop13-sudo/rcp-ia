"""
Genera los audios de la operadora con Kokoro (TTS neuronal libre, Apache 2.0), voz española "ef_dora".
Uso:
  pip install kokoro-onnx soundfile
  descargar kokoro-v1.0.onnx y voices-v1.0.bin de https://github.com/thewh1teagle/kokoro-onnx/releases
  npx tsx scripts/export-phrases.ts phrases.json
  python scripts/generate-voice.py phrases.json public/voice  (requiere ffmpeg)
"""
import json, os, subprocess, sys, tempfile
import soundfile as sf
from kokoro_onnx import Kokoro

phrases_path, out_dir = sys.argv[1], sys.argv[2]
model = sys.argv[3] if len(sys.argv) > 3 else "kokoro.onnx"
voices = sys.argv[4] if len(sys.argv) > 4 else "voices.bin"
voice = os.environ.get("VOICE", "ef_dora")
speed = float(os.environ.get("SPEED", "0.88"))  # ritmo pausado y tranquilo

os.makedirs(out_dir, exist_ok=True)
k = Kokoro(model, voices)
manifest = {}
for p in json.load(open(phrases_path, encoding="utf-8")):
    samples, sr = k.create(p["text"], voice=voice, speed=speed, lang="es")
    with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
        sf.write(tmp.name, samples, sr)
        out = os.path.join(out_dir, f"{p['id']}.mp3")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", tmp.name, "-af", "silenceremove=start_periods=1:start_threshold=-50dB,areverse,silenceremove=start_periods=1:start_threshold=-50dB,areverse",
                        "-ac", "1", "-b:a", "64k", out], check=True)
    manifest[p["id"]] = {"file": f"{p['id']}.mp3", "text": p["text"]}
    print(p["id"], "ok")
json.dump({"voice": voice, "engine": "kokoro-v1.0", "phrases": manifest}, open(os.path.join(out_dir, "manifest.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
