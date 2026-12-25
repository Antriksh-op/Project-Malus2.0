import { execFile } from 'child_process';
import { promisify } from 'util';
import type { MalusTool } from '../types';

const execFileAsync = promisify(execFile);

export const shellTools: MalusTool[] = [
  {
    name: 'run_powershell',
    description:
      'Execute a Windows PowerShell command and return its output. Use for checking system state, processes, disk space, or automating Windows tasks.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'PowerShell command to execute',
        },
      },
      required: ['command'],
    },
    async execute(args) {
      const command = String(args.command ?? '').trim();
      if (!command) {
        return { ok: false, output: 'Missing PowerShell command.' };
      }
      try {
        const { stdout, stderr } = await execFileAsync(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', command],
          { windowsHide: true, timeout: 15000, maxBuffer: 1024 * 1024 }
        );
        const combined = [stdout.trim(), stderr.trim()]
          .filter(Boolean)
          .join('\n');
        const capped =
          combined.length > 8000
            ? `${combined.slice(0, 8000)}\n... (truncated)`
            : combined || '(Command completed with no output)';
        return { ok: true, output: capped };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return { ok: false, output: `PowerShell error: ${msg}` };
      }
    },
  },
];
