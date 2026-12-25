import { BrowserWindow, screen } from 'electron';
import path from 'path';
import type { PillOrigin } from '../../shared/ipc';

export const ISLAND_BOUNDS = {
  width: 96,
  height: 48,
};

export const PILL_DIMENSIONS = {
  width: 52,
  height: 28,
  offsetX: 22,
  offsetY: 10,
};

export function createMalusWindow(
  isDev: boolean,
  devServerUrl: string
): BrowserWindow {
  const { workArea } = screen.getPrimaryDisplay();
  const x = workArea.x + Math.round((workArea.width - ISLAND_BOUNDS.width) / 2);
  const y = workArea.y + 10;

  const win = new BrowserWindow({
    width: ISLAND_BOUNDS.width,
    height: ISLAND_BOUNDS.height,
    x,
    y,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    hasShadow: false,
    focusable: true,
    title: 'Malus',
    webPreferences: {
      preload: path.join(__dirname, '../../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  if (isDev) {
    win.loadURL(devServerUrl);
  } else {
    win.loadFile(path.join(__dirname, '../../../dist/index.html'));
  }

  return win;
}

export function getExpandedPlacementFromIsland(
  islandBounds: Electron.Rectangle,
  targetSize: { width: number; height: number }
): { bounds: Electron.Rectangle; origin: PillOrigin } {
  const display = screen.getDisplayMatching(islandBounds);
  const { workArea } = display;

  const width = Math.min(targetSize.width, workArea.width);
  const height = Math.min(targetSize.height, workArea.height);

  const pillScreenX = islandBounds.x + PILL_DIMENSIONS.offsetX;
  const pillScreenY = islandBounds.y + PILL_DIMENSIONS.offsetY;
  const pillCenterX = pillScreenX + Math.round(PILL_DIMENSIONS.width / 2);
  const pillCenterY = pillScreenY + Math.round(PILL_DIMENSIONS.height / 2);

  let x = pillCenterX - Math.round(width / 2);
  const minX = workArea.x;
  const maxX = workArea.x + workArea.width - width;
  x = Math.max(minX, Math.min(x, maxX));

  const workAreaMidY = workArea.y + Math.round(workArea.height / 2);
  let y =
    pillCenterY >= workAreaMidY
      ? pillScreenY + PILL_DIMENSIONS.height + 10 - height
      : pillScreenY - 10;

  const minY = workArea.y;
  const maxY = workArea.y + workArea.height - height;
  y = Math.max(minY, Math.min(y, maxY));

  const originLeft = Math.max(
    12,
    Math.min(pillScreenX - x, width - PILL_DIMENSIONS.width - 12)
  );
  const originTop = Math.max(
    10,
    Math.min(pillScreenY - y, height - PILL_DIMENSIONS.height - 10)
  );

  return {
    bounds: { x, y, width, height },
    origin: { left: originLeft, top: originTop },
  };
}

export function clampWindowBoundsToWorkArea(
  currentBounds: Electron.Rectangle,
  targetSize: { width: number; height: number }
): Electron.Rectangle {
  const display = screen.getDisplayMatching(currentBounds);
  const { workArea } = display;
  const width = Math.min(targetSize.width, workArea.width);
  const height = Math.min(targetSize.height, workArea.height);

  const centerX = currentBounds.x + Math.round(currentBounds.width / 2);
  let x = centerX - Math.round(width / 2);
  x = Math.max(workArea.x, Math.min(x, workArea.x + workArea.width - width));

  let y = Math.max(
    workArea.y,
    Math.min(currentBounds.y, workArea.y + workArea.height - height)
  );

  return { x, y, width, height };
}
