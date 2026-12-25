import fs from 'fs';
import os from 'os';
import path from 'path';
import type { MalusTool } from '../types';

function resolveUserPath(inputPath: string): string {
  const home = os.homedir();
  const trimmed = inputPath.trim();
  if (!trimmed || trimmed === '~') return home;
  const lower = trimmed.toLowerCase();
  if (lower === 'desktop') return path.join(home, 'Desktop');
  if (lower === 'documents') return path.join(home, 'Documents');
  if (lower === 'downloads') return path.join(home, 'Downloads');
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) {
    return path.join(home, trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

export const fileTools: MalusTool[] = [
  {
    name: 'list_directory',
    description:
      'List files and folders inside a directory path. Supports shortcuts like Desktop, Documents, Downloads, or ~.',
    parameters: {
      type: 'object',
      properties: {
        dirPath: {
          type: 'string',
          description: 'Directory path to list',
        },
      },
      required: ['dirPath'],
    },
    async execute(args) {
      const target = resolveUserPath(String(args.dirPath ?? '~'));
      if (!fs.existsSync(target)) {
        return { ok: false, output: `Directory does not exist: ${target}` };
      }
      const entries = fs.readdirSync(target, { withFileTypes: true }).slice(0, 100);
      const lines = entries.map(
        (e) => `${e.isDirectory() ? '[DIR] ' : '[FILE]'} ${e.name}`
      );
      return {
        ok: true,
        output: `Contents of ${target} (${entries.length} items):\n${lines.join('\n')}`,
      };
    },
  },
  {
    name: 'read_text_file',
    description: 'Read the contents of a text file on the PC.',
    parameters: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Path to the file to read',
        },
      },
      required: ['filePath'],
    },
    async execute(args) {
      const target = resolveUserPath(String(args.filePath ?? ''));
      if (!fs.existsSync(target)) {
        return { ok: false, output: `File does not exist: ${target}` };
      }
      const stat = fs.statSync(target);
      if (stat.isDirectory()) {
        return { ok: false, output: `Path is a directory, not a file: ${target}` };
      }
      const content = fs.readFileSync(target, 'utf-8');
      const capped =
        content.length > 12000
          ? `${content.slice(0, 12000)}\n\n... (truncated at 12,000 chars)`
          : content;
      return { ok: true, output: capped };
    },
  },
  {
    name: 'write_text_file',
    description:
      'Create or overwrite a text file on the PC with the given content.',
    parameters: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Destination file path',
        },
        content: {
          type: 'string',
          description: 'Text content to write into the file',
        },
      },
      required: ['filePath', 'content'],
    },
    async execute(args) {
      const target = resolveUserPath(String(args.filePath ?? ''));
      const content = String(args.content ?? '');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, 'utf-8');
      return {
        ok: true,
        output: `Wrote ${content.length} characters to ${target}`,
      };
    },
  },
];
