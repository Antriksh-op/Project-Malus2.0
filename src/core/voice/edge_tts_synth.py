import asyncio
import base64
import json
import sys

import edge_tts


async def synth(text: str, voice: str, rate: str) -> str:
    communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
    chunks = []
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            chunks.append(chunk["data"])
    audio_bytes = b"".join(chunks)
    if not audio_bytes:
        return ""
    return base64.b64encode(audio_bytes).decode("ascii")


def main() -> None:
    raw = sys.stdin.read().strip()
    if not raw:
        sys.stdout.write(json.dumps({"ok": False, "error": "Empty input"}))
        return
    req = json.loads(raw)
    text = req.get("text", "").strip()
    voice = req.get("voice") or "en-US-AriaNeural"
    rate = req.get("rate") or "+0%"
    if not text:
        sys.stdout.write(json.dumps({"ok": False, "error": "Empty text"}))
        return
    b64 = asyncio.run(synth(text, voice, rate))
    if not b64:
        sys.stdout.write(json.dumps({"ok": False, "error": f"No audio returned for voice {voice}."}))
        return
    sys.stdout.write(json.dumps({"ok": True, "audioBase64": b64}))


if __name__ == "__main__":
    main()
