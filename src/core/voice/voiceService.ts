import { spawn, type ChildProcess } from 'child_process';
import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import { loadConfig } from '../config/configStore';
import { transcribeWithGroq } from '../providers/groqProvider';

let activeSpeakProc: ChildProcess | null = null;
let whisperProc: ChildProcess | null = null;
let whisperReadyPromise: Promise<void> | null = null;
let whisperBuffer = '';

interface PendingWhisperReq {
  resolve: (res: { ok: boolean; text?: string; error?: string }) => void;
}
const pendingWhisperReqs = new Map<string, PendingWhisperReq>();

function encodePsCommand(script: string): string {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function stripMarkdownForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' code snippet. ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function getAppRoot(): string {
  return app.isPackaged ? path.dirname(app.getPath('exe')) : process.cwd();
}

function getVenvPythonPath(): string {
  const root = getAppRoot();
  const winVenv = path.join(root, '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(winVenv)) return winVenv;
  return 'python';
}

function getWorkerScriptPath(): string {
  const srcPath = path.join(getAppRoot(), 'src', 'core', 'voice', 'whisper_worker.py');
  if (fs.existsSync(srcPath)) return srcPath;
  return path.join(__dirname, 'whisper_worker.py');
}

function ensureWhisperWorker(): Promise<void> {
  if (whisperProc && !whisperProc.killed && whisperReadyPromise) {
    return whisperReadyPromise;
  }

  const pythonExe = getVenvPythonPath();
  const workerPath = getWorkerScriptPath();

  whisperReadyPromise = new Promise((resolve, reject) => {
    const proc = spawn(pythonExe, ['-u', workerPath], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    whisperProc = proc;
    whisperBuffer = '';

    let resolved = false;
    let stderrLog = '';

    proc.stdout.on('data', (chunk: Buffer) => {
      whisperBuffer += chunk.toString('utf-8');
      const lines = whisperBuffer.split('\n');
      whisperBuffer = lines.pop() ?? '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          const msg = JSON.parse(trimmed) as {
            ready?: boolean;
            id?: string;
            ok?: boolean;
            text?: string;
            error?: string;
          };
          if (msg.ready && !resolved) {
            resolved = true;
            resolve();
            continue;
          }
          if (msg.id) {
            const pending = pendingWhisperReqs.get(msg.id);
            if (pending) {
              pendingWhisperReqs.delete(msg.id);
              pending.resolve({
                ok: Boolean(msg.ok),
                text: msg.text,
                error: msg.error,
              });
            }
          }
        } catch {
          // ignore non-JSON log lines
        }
      }
    });

    proc.stderr.on('data', (chunk: Buffer) => {
      stderrLog += chunk.toString('utf-8');
    });

    proc.on('close', () => {
      if (whisperProc === proc) {
        whisperProc = null;
        whisperReadyPromise = null;
      }
      for (const [id, pending] of pendingWhisperReqs.entries()) {
        pendingWhisperReqs.delete(id);
        pending.resolve({
          ok: false,
          error: stderrLog.trim() || 'Whisper worker stopped.',
        });
      }
      if (!resolved) {
        resolved = true;
        reject(new Error(stderrLog.trim() || 'Whisper worker failed to start.'));
      }
    });

    proc.on('error', (err) => {
      if (!resolved) {
        resolved = true;
        reject(err);
      }
    });
  });

  return whisperReadyPromise;
}

export function warmupWhisperWorker(): void {
  void ensureWhisperWorker().catch(() => {});
}

export function stopVoiceListen(): void {
  // No-op for persistent worker; audio capture is controlled by renderer.
}

export function shutdownVoiceWorkers(): void {
  stopSpeaking();
  if (whisperProc && !whisperProc.killed) {
    whisperProc.kill();
  }
  whisperProc = null;
  whisperReadyPromise = null;
}

export async function transcribeWavBase64(wavBase64: string): Promise<{
  ok: boolean;
  text?: string;
  error?: string;
}> {
  if (!wavBase64) {
    return { ok: true, text: '' };
  }
  const config = loadConfig();
  if (config.voiceSttProvider !== 'local' && config.groqApiKey.trim()) {
    return transcribeWithGroq(config.groqApiKey, wavBase64);
  }
  try {
    await ensureWhisperWorker();
    const proc = whisperProc;
    if (!proc || !proc.stdin || !proc.stdin.writable) {
      return { ok: false, error: 'Whisper worker is not ready.' };
    }

    const id = `w-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return await new Promise((resolve) => {
      pendingWhisperReqs.set(id, { resolve });
      proc.stdin!.write(
        `${JSON.stringify({ id, wavBase64, beamSize: 1 })}\n`
      );
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export const NEURAL_VOICES: string[] = [
  'en-US-AriaNeural',
  'en-US-GuyNeural',
  'en-US-JennyNeural',
  'en-IN-NeerjaNeural',
  'en-IN-PrabhatNeural',
  'hi-IN-SwaraNeural',
  'hi-IN-MadhurNeural',
  'en-GB-SoniaNeural',
  'en-GB-RyanNeural',
];

function getSynthScriptPath(): string {
  const srcPath = path.join(getAppRoot(), 'src', 'core', 'voice', 'edge_tts_synth.py');
  if (fs.existsSync(srcPath)) return srcPath;
  return path.join(__dirname, 'edge_tts_synth.py');
}

function formatEdgeRate(rate: number): string {
  const pct = Math.max(-50, Math.min(80, Math.round(rate * 10)));
  return pct >= 0 ? `+${pct}%` : `${pct}%`;
}

export async function synthesizeEdgeTts(
  rawText: string,
  options?: { voiceName?: string; rate?: number }
): Promise<{ ok: boolean; audioDataUrl?: string; error?: string }> {
  const clean = stripMarkdownForSpeech(rawText);
  if (!clean) return { ok: false, error: 'Nothing to speak.' };

  const hasDevanagari = /[\u0900-\u097F]/.test(clean);
  const hasKorean = /[\uAC00-\uD7AF]/.test(clean);
  const hasJapanese = /[\u3040-\u30FF]/.test(clean);
  const hasChinese = /[\u4E00-\u9FFF]/.test(clean);

  const selected =
    options?.voiceName && options.voiceName.includes('Neural')
      ? options.voiceName
      : NEURAL_VOICES[0];

  let voice = selected;
  if (hasDevanagari && !selected.startsWith('hi-IN-')) {
    const isMale = /Guy|Prabhat|Ryan|Madhur/i.test(selected);
    voice = isMale ? 'hi-IN-MadhurNeural' : 'hi-IN-SwaraNeural';
  } else if (hasKorean) {
    voice = 'ko-KR-SunHiNeural';
  } else if (hasJapanese) {
    voice = 'ja-JP-NanamiNeural';
  } else if (hasChinese) {
    voice = 'zh-CN-XiaoxiaoNeural';
  }
  const rate = formatEdgeRate(
    Number.isFinite(options?.rate) ? options!.rate! : 1
  );

  const pythonExe = getVenvPythonPath();
  const scriptPath = getSynthScriptPath();

  return new Promise((resolve) => {
    const proc = spawn(pythonExe, ['-u', scriptPath], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    proc.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf-8');
    });
    proc.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf-8');
    });

    proc.on('close', () => {
      try {
        const parsed = JSON.parse(stdout.trim()) as {
          ok?: boolean;
          audioBase64?: string;
          error?: string;
        };
        if (parsed.ok && parsed.audioBase64) {
          resolve({
            ok: true,
            audioDataUrl: `data:audio/mpeg;base64,${parsed.audioBase64}`,
          });
          return;
        }
        resolve({
          ok: false,
          error: parsed.error || stderr.trim() || 'Edge TTS failed.',
        });
      } catch {
        resolve({
          ok: false,
          error: stderr.trim() || 'Edge TTS returned invalid output.',
        });
      }
    });

    proc.on('error', (err) => {
      resolve({ ok: false, error: err.message });
    });

    proc.stdin.write(JSON.stringify({ text: clean, voice, rate }));
    proc.stdin.end();
  });
}

export async function listTtsVoices(): Promise<string[]> {
  return NEURAL_VOICES;
}

export function stopSpeaking(onState?: (speaking: boolean) => void): void {
  if (activeSpeakProc && !activeSpeakProc.killed) {
    activeSpeakProc.kill();
  }
  activeSpeakProc = null;
  onState?.(false);
}

export function speakText(
  rawText: string,
  options?: { voiceName?: string; rate?: number },
  onState?: (speaking: boolean) => void
): void {
  stopSpeaking(onState);

  const clean = stripMarkdownForSpeech(rawText);
  if (!clean) return;

  const escapedText = clean.replace(/'/g, "''");
  const voiceLine = options?.voiceName
    ? `try { $synth.SelectVoice('${options.voiceName.replace(/'/g, "''")}') } catch {}`
    : '';
  const rate = Number.isFinite(options?.rate) ? Math.round(options!.rate!) : 1;

  const psScript = `
Add-Type -AssemblyName System.Speech
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
${voiceLine}
$synth.Rate = ${rate}
$synth.Speak('${escapedText}')
$synth.Dispose()
`;

  const proc = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodePsCommand(psScript)],
    { windowsHide: true }
  );
  activeSpeakProc = proc;
  onState?.(true);

  const finish = () => {
    if (activeSpeakProc === proc) {
      activeSpeakProc = null;
      onState?.(false);
    }
  };

  proc.on('close', finish);
  proc.on('error', finish);
}
