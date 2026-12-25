let currentAudio: HTMLAudioElement | null = null;
let playbackToken = 0;

export function stopAudioPlayback(): void {
  playbackToken++;
  if (currentAudio) {
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio.src = '';
    currentAudio = null;
  }
  window.malus?.stopSpeaking?.();
}

export async function speakWithNeuralVoice(
  text: string,
  onStateChange?: (speaking: boolean) => void
): Promise<{ ok: boolean; error?: string }> {
  stopAudioPlayback();
  const token = playbackToken;
  if (!text.trim()) return { ok: false, error: 'Empty text' };

  onStateChange?.(true);
  try {
    const res = await window.malus?.synthesizeSpeech?.(text);
    if (token !== playbackToken) {
      return { ok: false };
    }
    if (res?.ok && res.audioDataUrl) {
      const audio = new Audio(res.audioDataUrl);
      currentAudio = audio;
      audio.onended = () => {
        if (currentAudio === audio) {
          currentAudio = null;
          onStateChange?.(false);
        }
      };
      audio.onerror = () => {
        if (currentAudio === audio) {
          currentAudio = null;
          onStateChange?.(false);
        }
      };
      await audio.play();
      return { ok: true };
    }
    onStateChange?.(false);
    return {
      ok: false,
      error: res?.error || 'Edge TTS unavailable — restart app.',
    };
  } catch (err) {
    if (token === playbackToken) {
      onStateChange?.(false);
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Edge TTS failed.',
    };
  }
}
