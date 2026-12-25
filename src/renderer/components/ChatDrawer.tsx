import { useRef, type PointerEvent } from 'react';
import type { ChatSessionSummary } from '../../shared/ai';

interface ChatDrawerProps {
  chats: ChatSessionSummary[];
  activeChatId: string | null;
  isIncognito: boolean;
  onSelectChat: (id: string) => void;
  onDeleteChat: (id: string) => void;
  onNewChat: () => void;
  onNewIncognito: () => void;
  onClose: () => void;
  onDragStart: (e: PointerEvent<HTMLElement>) => void;
  onDragMove: (e: PointerEvent<HTMLElement>) => void;
  onDragEnd: (e: PointerEvent<HTMLElement>) => void;
}

function formatDate(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export function ChatDrawer({
  chats,
  activeChatId,
  isIncognito,
  onSelectChat,
  onDeleteChat,
  onNewChat,
  onNewIncognito,
  onClose,
  onDragStart,
  onDragMove,
  onDragEnd,
}: ChatDrawerProps) {
  const backdropDownPos = useRef<{ x: number; y: number } | null>(null);

  return (
    <div
      className="drawer-overlay"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          backdropDownPos.current = { x: e.screenX, y: e.screenY };
          onDragStart(e);
        }
      }}
      onPointerMove={onDragMove}
      onPointerUp={(e) => {
        onDragEnd(e);
        if (e.target === e.currentTarget && backdropDownPos.current) {
          const dist =
            Math.abs(e.screenX - backdropDownPos.current.x) +
            Math.abs(e.screenY - backdropDownPos.current.y);
          backdropDownPos.current = null;
          if (dist < 6) {
            onClose();
          }
        }
      }}
    >
      <aside className="drawer-panel">
        <div
          className="drawer-header"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
        >
          <h3>Chats</h3>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label="Close chats"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
            >
              <line x1="6" y1="6" x2="18" y2="18" />
              <line x1="18" y1="6" x2="6" y2="18" />
            </svg>
          </button>
        </div>

        <div className="drawer-actions">
          <button
            type="button"
            className="btn btn-primary drawer-action-btn"
            onClick={() => {
              onNewChat();
              onClose();
            }}
          >
            + New Chat
          </button>
          <button
            type="button"
            className={`btn drawer-action-btn ${isIncognito ? 'btn-incognito-active' : ''}`}
            onClick={() => {
              onNewIncognito();
              onClose();
            }}
          >
            Incognito
          </button>
        </div>

        <div className="drawer-list">
          {chats.length === 0 ? (
            <div className="drawer-empty">No saved chats yet.</div>
          ) : (
            chats.map((chat) => (
              <div
                key={chat.id}
                className={`drawer-item ${
                  !isIncognito && activeChatId === chat.id ? 'is-active' : ''
                }`}
                onClick={() => {
                  onSelectChat(chat.id);
                  onClose();
                }}
              >
                <div className="drawer-item-info">
                  <div className="drawer-item-title">{chat.title}</div>
                  <div className="drawer-item-meta">
                    {chat.messageCount} msgs · {formatDate(chat.updatedAt)}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-icon btn-danger drawer-delete-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteChat(chat.id);
                  }}
                  title="Delete chat"
                  aria-label="Delete chat"
                >
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  </svg>
                </button>
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
