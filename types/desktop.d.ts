export interface DesktopSource {
  id: string;
  name: string;
  display_id: string;
  thumbnail: string;
  appIcon: string | null;
  type: 'screen' | 'window';
}

export interface DesktopPermissions {
  camera: string;
  microphone: string;
  screen: string;
}

export interface DesktopAPI {
  isElectron: boolean;
  platform: string;
  getSources: () => Promise<DesktopSource[]>;
  checkPermissions: () => Promise<DesktopPermissions>;
  requestMediaPermissions: () => Promise<DesktopPermissions>;
  openScreenPermissionsSettings: () => Promise<boolean>;
}

declare global {
  interface Window {
    desktopAPI?: DesktopAPI;
  }
}
