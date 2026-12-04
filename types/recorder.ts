export type CameraShape = 'circle' | 'rounded';

export type CameraSize = 'small' | 'medium' | 'large';

export type CameraCorner =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'custom';

export type WatermarkCorner =
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right';

export type WatermarkMode = 'text' | 'image';

export interface WatermarkConfig {
  enabled: boolean;
  mode: WatermarkMode;
  text: string;
  imageDataUrl: string | null;
  imageName: string | null;
  corner: WatermarkCorner;
  /** Opacity from 0.2 to 1.0 */
  opacity: number;
}

export type VideoFormatId =
  | 'mp4-h264'
  | 'webm-vp9'
  | 'webm-h264'
  | 'webm-vp8'
  | 'mkv-h264';

export interface VideoFormatPreset {
  id: VideoFormatId;
  label: string;
  shortLabel: string;
  extension: 'mp4' | 'webm' | 'mkv';
  mimeCandidates: readonly string[];
}

export interface AvailableVideoFormat extends VideoFormatPreset {
  supported: boolean;
  resolvedMimeType: string | null;
}

export const VIDEO_FORMAT_PRESETS: readonly VideoFormatPreset[] = [
  {
    id: 'mp4-h264',
    label: 'MP4 (H.264 / AAC)',
    shortLabel: 'MP4',
    extension: 'mp4',
    mimeCandidates: [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1.640028,mp4a.40.2',
      'video/mp4;codecs=h264,aac',
      'video/mp4;codecs=avc1',
      'video/mp4',
    ],
  },
  {
    id: 'webm-vp9',
    label: 'WebM (VP9 / Opus)',
    shortLabel: 'WebM VP9',
    extension: 'webm',
    mimeCandidates: [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp9',
      'video/webm',
    ],
  },
  {
    id: 'webm-h264',
    label: 'WebM (H.264 / Opus)',
    shortLabel: 'WebM H.264',
    extension: 'webm',
    mimeCandidates: ['video/webm;codecs=h264,opus', 'video/webm;codecs=h264'],
  },
  {
    id: 'webm-vp8',
    label: 'WebM (VP8 / Opus)',
    shortLabel: 'WebM VP8',
    extension: 'webm',
    mimeCandidates: ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8'],
  },
  {
    id: 'mkv-h264',
    label: 'MKV (Matroska)',
    shortLabel: 'MKV',
    extension: 'mkv',
    mimeCandidates: [
      'video/x-matroska;codecs=avc1,opus',
      'video/x-matroska;codecs=vp9,opus',
      'video/x-matroska;codecs=avc1',
      'video/x-matroska',
    ],
  },
] as const;

export type RecorderState = 'idle' | 'previewing' | 'recording' | 'paused' | 'review';

export interface PipLayoutConfig {
  shape: CameraShape;
  size: CameraSize;
  corner: CameraCorner;
  visible: boolean;
  /** Custom X coordinate in 1920x1080 canvas space when corner === 'custom' */
  customX: number;
  /** Custom Y coordinate in 1920x1080 canvas space when corner === 'custom' */
  customY: number;
}

export interface RecordedAsset {
  url: string;
  blob: Blob;
  sizeBytes: number;
  durationSec: number;
  mimeType: string;
  extension: 'mp4' | 'webm' | 'mkv';
  formatLabel: string;
  filename: string;
}

export interface AudioLevels {
  mic: number;
  system: number;
}

export const CANVAS_WIDTH = 1920;
export const CANVAS_HEIGHT = 1080;
export const PIP_MARGIN = 40;

export const CAMERA_SIZE_PX: Record<CameraSize, number> = {
  small: 190,
  medium: 260,
  large: 340,
};

/**
 * Resolve the exact top-left (x, y) coordinates and diameter of the PiP bubble
 * inside the 1920x1080 compositing canvas.
 */
export function resolvePipRect(config: PipLayoutConfig): {
  x: number;
  y: number;
  diameter: number;
} {
  const diameter = CAMERA_SIZE_PX[config.size];
  const minPos = 24;
  const maxX = CANVAS_WIDTH - diameter - minPos;
  const maxY = CANVAS_HEIGHT - diameter - minPos;

  if (config.corner === 'custom') {
    return {
      x: Math.max(minPos, Math.min(maxX, config.customX)),
      y: Math.max(minPos, Math.min(maxY, config.customY)),
      diameter,
    };
  }

  switch (config.corner) {
    case 'top-left':
      return { x: PIP_MARGIN, y: PIP_MARGIN, diameter };
    case 'top-right':
      return { x: CANVAS_WIDTH - diameter - PIP_MARGIN, y: PIP_MARGIN, diameter };
    case 'bottom-left':
      return { x: PIP_MARGIN, y: CANVAS_HEIGHT - diameter - PIP_MARGIN, diameter };
    case 'bottom-right':
    default:
      return {
        x: CANVAS_WIDTH - diameter - PIP_MARGIN,
        y: CANVAS_HEIGHT - diameter - PIP_MARGIN,
        diameter,
      };
  }
}
