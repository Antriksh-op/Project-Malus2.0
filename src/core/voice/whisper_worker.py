import base64
import io
import json
import os
import sys
import wave

import numpy as np
from faster_whisper import WhisperModel

MODEL_SIZE = os.environ.get("MALUS_WHISPER_MODEL", "small")
model = WhisperModel(MODEL_SIZE, device="cpu", compute_type="int8", cpu_threads=3)

sys.stdout.write(json.dumps({"ready": True, "model": MODEL_SIZE}) + "\n")
sys.stdout.flush()


def wav_bytes_to_float32(wav_bytes: bytes) -> np.ndarray:
    with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
        frames = wf.readframes(wf.getnframes())
    pcm = np.frombuffer(frames, dtype=np.int16)
    return pcm.astype(np.float32) / 32768.0


for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    req_id = None
    try:
        req = json.loads(line)
        req_id = req.get("id")
        wav_b64 = req.get("wavBase64", "")
        beam = int(req.get("beamSize", 1))
        lang = req.get("language", "en") or None

        if not wav_b64:
            out = {"id": req_id, "ok": True, "text": ""}
        else:
            audio = wav_bytes_to_float32(base64.b64decode(wav_b64))
            if audio.size < 3200:
                out = {"id": req_id, "ok": True, "text": ""}
            else:
                segments, _info = model.transcribe(
                    audio,
                    language=lang,
                    beam_size=beam,
                    vad_filter=True,
                    no_speech_threshold=0.6,
                    condition_on_previous_text=False,
                )
                text = " ".join(
                    seg.text.strip() for seg in segments if seg.text.strip()
                ).strip()
                out = {"id": req_id, "ok": True, "text": text}
    except Exception as exc:
        out = {"id": req_id, "ok": False, "error": str(exc)}

    sys.stdout.write(json.dumps(out) + "\n")
    sys.stdout.flush()
