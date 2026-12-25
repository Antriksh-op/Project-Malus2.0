import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import type { MemoryItem } from '../../shared/ai';

function getMemoryFilePath(): string {
  return path.join(app.getPath('userData'), 'malus-memories.json');
}

export function listMemories(): MemoryItem[] {
  const filePath = getMemoryFilePath();
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as MemoryItem[]).sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function writeMemories(items: MemoryItem[]): void {
  const filePath = getMemoryFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(items, null, 2), 'utf-8');
}

export function addMemory(content: string): MemoryItem[] {
  const trimmed = content.trim();
  if (!trimmed) return listMemories();

  const items = listMemories();
  const duplicate = items.find(
    (m) => m.content.toLowerCase() === trimmed.toLowerCase()
  );
  if (duplicate) {
    return items;
  }

  const now = Date.now();
  const next: MemoryItem[] = [
    {
      id: `mem-${now}-${Math.random().toString(36).slice(2, 7)}`,
      content: trimmed,
      createdAt: now,
      updatedAt: now,
    },
    ...items,
  ];
  writeMemories(next);
  return next;
}

export function updateMemory(id: string, content: string): MemoryItem[] {
  const trimmed = content.trim();
  const items = listMemories();
  const idx = items.findIndex((m) => m.id === id);
  if (idx === -1) return items;
  if (!trimmed) {
    return deleteMemory(id);
  }
  items[idx] = {
    ...items[idx],
    content: trimmed,
    updatedAt: Date.now(),
  };
  writeMemories(items);
  return items;
}

export function deleteMemory(id: string): MemoryItem[] {
  const next = listMemories().filter((m) => m.id !== id);
  writeMemories(next);
  return next;
}
