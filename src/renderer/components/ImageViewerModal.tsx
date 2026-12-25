import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react';

interface ImageViewerModalProps {
  src: string;
  onClose: () => void;
  onDragStart: (e: PointerEvent<HTMLElement>) => void;
  onDragMove: (e: PointerEvent<HTMLElement>) => void;
  onDragEnd: (e: PointerEvent<HTMLElement>) => void;
}

async function copyImageToClipboard(src: string): Promise<boolean> {
  try {
    const img = new Image();
    img.src = src;
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image load failed'));
    });

    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    ctx.drawImage(img, 0, 0);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/png')
    );
    if (!pngBlob) return false;

    await navigator.clipboard.write([
      new ClipboardItem({ 'image/png': pngBlob }),
    ]);
    return true;
  } catch {
    return false;
  }
}

export function ImageViewerModal({
  src,
  onClose,
  onDragStart,
  onDragMove,
  onDragEnd,
}: ImageViewerModalProps) {
  const [zoom, setZoom] = useState(1);
  const [copied, setCopied] = useState(false);
  const backdropDownPos = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.15 : -0.15;
    setZoom((z) =>
      Math.max(0.5, Math.min(4, Number((z + step).toFixed(2))))
    );
  };

  const handleDownload = () => {
    const ext = src.startsWith('data:image/png') ? 'png' : 'jpg';
    const link = document.createElement('a');
    link.href = src;
    link.download = `malus-image-${Date.now()}.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleCopy = async () => {
    const ok = await copyImageToClipboard(src);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div
      className="image-viewer-overlay"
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
      <div className="image-viewer-card">
        <div
          className="image-viewer-toolbar"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
        >
          <div className="image-viewer-group">
            <button
              type="button"
              className="btn btn-icon"
              onClick={() =>
                setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))
              }
              title="Zoom out"
              aria-label="Zoom out"
            >
              −
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setZoom(1)}
              title="Reset zoom"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              className="btn btn-icon"
              onClick={() =>
                setZoom((z) => Math.min(4, Number((z + 0.25).toFixed(2))))
              }
              title="Zoom in"
              aria-label="Zoom in"
            >
              +
            </button>
          </div>

          <div className="image-viewer-group">
            <button
              type="button"
              className="btn btn-icon"
              onClick={() => void handleCopy()}
              title={copied ? 'Copied!' : 'Copy image'}
              aria-label="Copy image"
            >
              {copied ? (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#34d399"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : (
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                </svg>
              )}
            </button>
            <button
              type="button"
              className="btn btn-icon"
              onClick={handleDownload}
              title="Download image"
              aria-label="Download image"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" y1="15" x2="12" y2="3" />
              </svg>
            </button>
            <button
              type="button"
              className="btn btn-icon btn-danger"
              onClick={onClose}
              title="Close"
              aria-label="Close"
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
        </div>

        <div className="image-viewer-stage" onWheel={handleWheel}>
          <img
            src={src}
            alt="Expanded preview"
            style={{ transform: `scale(${zoom})` }}
          />
        </div>
      </div>
    </div>
  );
}
