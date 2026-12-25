import { execFile } from 'child_process';
import { shell } from 'electron';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import type { MalusTool } from '../types';

const execFileAsync = promisify(execFile);

function resolveShortcutPath(target: string): string {
  const home = os.homedir();
  const trimmed = target.trim();
  const lower = trimmed.toLowerCase();
  if (lower === 'desktop') return path.join(home, 'Desktop');
  if (lower === 'documents') return path.join(home, 'Documents');
  if (lower === 'downloads') return path.join(home, 'Downloads');
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(home, trimmed.slice(2));
  }
  return trimmed;
}

export const systemTools: MalusTool[] = [
  {
    name: 'get_system_info',
    description:
      'Get current local date/time, PC hardware info, RAM usage, OS, username, and user folder paths.',
    parameters: {
      type: 'object',
      properties: {},
    },
    async execute() {
      const cpus = os.cpus();
      const totalMemGb = (os.totalmem() / 1024 ** 3).toFixed(1);
      const freeMemGb = (os.freemem() / 1024 ** 3).toFixed(1);
      const home = os.homedir();
      const info = {
        localTime: new Date().toLocaleString(),
        hostname: os.hostname(),
        username: os.userInfo().username,
        platform: `${os.platform()} ${os.release()}`,
        cpu: cpus[0]?.model ?? 'Unknown',
        cpuThreads: cpus.length,
        memoryFreeGb: freeMemGb,
        memoryTotalGb: totalMemGb,
        homeDir: home,
        desktopDir: path.join(home, 'Desktop'),
        documentsDir: path.join(home, 'Documents'),
        downloadsDir: path.join(home, 'Downloads'),
      };
      return { ok: true, output: JSON.stringify(info, null, 2) };
    },
  },
  {
    name: 'open_target',
    description:
      'Open an application (e.g. notepad, calc, chrome, code), a file/folder path (e.g. Desktop, Downloads, C:\\...), or a website URL (https://...).',
    parameters: {
      type: 'object',
      properties: {
        target: {
          type: 'string',
          description:
            'App name, file/folder path, or URL starting with http:// or https://',
        },
      },
      required: ['target'],
    },
    async execute(args) {
      const raw = String(args.target ?? '').trim();
      if (!raw) {
        return { ok: false, output: 'Missing target to open.' };
      }

      if (/^https?:\/\//i.test(raw)) {
        await shell.openExternal(raw);
        return { ok: true, output: `Opened URL: ${raw}` };
      }

      const resolved = resolveShortcutPath(raw);
      if (/^[a-zA-Z]:[\\/]/.test(resolved) || resolved.startsWith('\\\\')) {
        const errMsg = await shell.openPath(resolved);
        if (errMsg) {
          return { ok: false, output: `Failed to open path: ${errMsg}` };
        }
        return { ok: true, output: `Opened path: ${resolved}` };
      }

      // Launch app by executable/command name on Windows
      await execFileAsync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Start-Process -FilePath '${raw.replace(/'/g, "''")}'`,
        ],
        { windowsHide: true, timeout: 8000 }
      );
      return { ok: true, output: `Launched: ${raw}` };
    },
  },
];
