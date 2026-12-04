const {
  app,
  BrowserWindow,
  desktopCapturer,
  ipcMain,
  session,
  shell,
  systemPreferences,
} = require('electron');
const path = require('path');

let mainWindow = null;

/**
 * Check current OS media access permissions (macOS returns granular statuses;
 * Windows/Linux grant access at capture time via Chromium permission handlers).
 */
function getPermissionStatus() {
  if (process.platform === 'darwin') {
    return {
      camera: systemPreferences.getMediaAccessStatus('camera'),
      microphone: systemPreferences.getMediaAccessStatus('microphone'),
      screen: systemPreferences.getMediaAccessStatus('screen'),
    };
  }

  return {
    camera: 'granted',
    microphone: 'granted',
    screen: 'granted',
  };
}

/**
 * Prompt macOS user for camera and microphone permissions on startup or demand.
 */
async function requestMediaPermissions() {
  if (process.platform === 'darwin') {
    const cameraStatus = systemPreferences.getMediaAccessStatus('camera');
    if (cameraStatus === 'not-determined') {
      await systemPreferences.askForMediaAccess('camera');
    }

    const micStatus = systemPreferences.getMediaAccessStatus('microphone');
    if (micStatus === 'not-determined') {
      await systemPreferences.askForMediaAccess('microphone');
    }
  }

  return getPermissionStatus();
}

/**
 * Configure Chromium session permission handlers so getUserMedia and desktop
 * capture streams succeed seamlessly on macOS and Windows.
 */
function configureSessionPermissions() {
  const allowedPermissions = new Set([
    'media',
    'display-capture',
    'audioCapture',
    'videoCapture',
    'mediaKeySystem',
  ]);

  session.defaultSession.setPermissionCheckHandler((_webContents, permission) => {
    return allowedPermissions.has(permission);
  });

  session.defaultSession.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(allowedPermissions.has(permission));
    }
  );
}

/**
 * Register IPC handlers for screen/window source enumeration and permissions.
 */
function registerIpcHandlers() {
  ipcMain.handle('desktop:get-sources', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 480, height: 270 },
      fetchWindowIcons: true,
    });

    return sources.map((source) => ({
      id: source.id,
      name: source.name,
      display_id: source.display_id || '',
      thumbnail: source.thumbnail.toDataURL(),
      appIcon:
        source.appIcon && !source.appIcon.isEmpty()
          ? source.appIcon.toDataURL()
          : null,
      type: source.id.startsWith('screen:') ? 'screen' : 'window',
    }));
  });

  ipcMain.handle('desktop:check-permissions', () => {
    return getPermissionStatus();
  });

  ipcMain.handle('desktop:request-permissions', async () => {
    return requestMediaPermissions();
  });

  ipcMain.handle('desktop:open-screen-settings', async () => {
    if (process.platform === 'darwin') {
      await shell.openExternal(
        'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
      );
      return true;
    }
    return false;
  });
}

function createMainWindow() {
  const isMac = process.platform === 'darwin';

  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    backgroundColor: '#0F172A',
    title: 'StudioCast',
    titleBarStyle: 'hiddenInset',
    ...(isMac
      ? { trafficLightPosition: { x: 16, y: 16 } }
      : {
          titleBarOverlay: {
            color: '#0F172A',
            symbolColor: '#CBD5E1',
            height: 44,
          },
        }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  // Load Expo web dev server in development or exported dist bundle in production
  const devUrl = process.env.ELECTRON_START_URL || 'http://localhost:8081';
  if (!app.isPackaged) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  configureSessionPermissions();
  registerIpcHandlers();
  await requestMediaPermissions();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
