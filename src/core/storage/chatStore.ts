import { app } from 'electron';
import fs from 'fs';
import path from 'path';
import type { ChatSession, ChatSessionSummary } from '../../shared/ai';

function getChatsFilePath(): string {
  return path.join(app.getPath('userData'), 'malus-chats.json');
}

function readAllChats(): ChatSession[] {
  const filePath = getChatsFilePath();
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ChatSession[]) : [];
  } catch {
    return [];
  }
}

function writeAllChats(chats: ChatSession[]): void {
  const filePath = getChatsFilePath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(chats, null, 2), 'utf-8');
}

function toSummaries(chats: ChatSession[]): ChatSessionSummary[] {
  return [...chats]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((c) => ({
      id: c.id,
      title: c.title,
      updatedAt: c.updatedAt,
      messageCount: c.messages.length,
    }));
}

export function listChats(): ChatSessionSummary[] {
  return toSummaries(readAllChats());
}

export function getChatById(id: string): ChatSession | null {
  return readAllChats().find((c) => c.id === id) ?? null;
}

export function saveChatSession(session: ChatSession): ChatSessionSummary[] {
  const chats = readAllChats();
  const idx = chats.findIndex((c) => c.id === session.id);
  if (idx !== -1) {
    chats[idx] = session;
  } else {
    chats.unshift(session);
  }
  writeAllChats(chats);
  return toSummaries(chats);
}

export function deleteChatSession(id: string): ChatSessionSummary[] {
  const next = readAllChats().filter((c) => c.id !== id);
  writeAllChats(next);
  return toSummaries(next);
}

export function updateChatTitle(id: string, title: string): ChatSessionSummary[] {
  const chats = readAllChats();
  const idx = chats.findIndex((c) => c.id === id);
  if (idx !== -1) {
    chats[idx] = { ...chats[idx], title };
    writeAllChats(chats);
  }
  return toSummaries(chats);
}
