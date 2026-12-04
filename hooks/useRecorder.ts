import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DesktopSource } from '../types/desktop';
import {
  AudioLevels,
  AvailableVideoFormat,
  CameraCorner,
  CameraShape,
  CameraSize,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  PipLayoutConfig,
  RecordedAsset,
  RecorderState,
  resolvePipRect,
  VIDEO_FORMAT_PRESETS,
  VideoFormatId,
  WatermarkConfig,
  WatermarkCorner,
  WatermarkMode,
} from '../types/recorder';

const TARGET_FPS = 30;
const FRAME_INTERVAL_MS = 1000 / TARGET_FPS;
const VIDEO_BITRATE_BPS = 6_000_000; // 6 Mbps
const AUDIO_BITRATE_BPS = 192_000;
const CANVAS_LETTERBOX_COLOR = '#020617';
const WATERMARK_MARGIN = 40;

const DEFAULT_PIP_CONFIG: PipLayoutConfig = {
  shape: 'circle',
  size: 'medium',
  corner: 'bottom-right',
  visible: true,
  customX: CANVAS_WIDTH - 260 - 40,
  customY: CANVAS_HEIGHT - 260 - 40,
};

const DEFAULT_WATERMARK_CONFIG: WatermarkConfig = {
  enabled: false,
  mode: 'text',
  text: 'StudioCast',
  imageDataUrl: null,
  imageName: null,
  corner: 'top-right',
  opacity: 0.75,
};

function formatTimestampFilename(date: Date, extension: 'mp4' | 'webm' | 'mkv'): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `studiocast-${yyyy}-${mm}-${dd}-${hh}-${min}-${ss}.${extension}`;
}

function probeAvailableFormats(): AvailableVideoFormat[] {
  const hasRecorder = typeof MediaRecorder !== 'undefined';

  return VIDEO_FORMAT_PRESETS.map((preset) => {
    let resolvedMimeType: string | null = null;
    if (hasRecorder && typeof MediaRecorder.isTypeSupported === 'function') {
      for (const candidate of preset.mimeCandidates) {
        if (MediaRecorder.isTypeSupported(candidate)) {
          resolvedMimeType = candidate;
          break;
        }
      }
    }

    return {
      ...preset,
      supported: resolvedMimeType !== null,
      resolvedMimeType,
    };
  });
}

function getDefaultFormatId(formats: AvailableVideoFormat[]): VideoFormatId {
  const preferredOrder: VideoFormatId[] = [
    'webm-vp9',
    'mp4-h264',
    'webm-h264',
    'webm-vp8',
    'mkv-h264',
  ];
  for (const id of preferredOrder) {
    const found = formats.find((f) => f.id === id && f.supported);
    if (found) return found.id;
  }
  return 'webm-vp9';
}

function tracePipPath(
  ctx: CanvasRenderingContext2D,
  shape: CameraShape,
  x: number,
  y: number,
  diameter: number
): void {
  ctx.beginPath();
  if (shape === 'circle') {
    const r = diameter / 2;
    ctx.arc(x + r, y + r, r, 0, Math.PI * 2);
  } else {
    const radius = Math.round(diameter * 0.14);
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, diameter, diameter, radius);
    } else {
      ctx.moveTo(x + radius, y);
      ctx.lineTo(x + diameter - radius, y);
      ctx.quadraticCurveTo(x + diameter, y, x + diameter, y + radius);
      ctx.lineTo(x + diameter, y + diameter - radius);
      ctx.quadraticCurveTo(x + diameter, y + diameter, x + diameter - radius, y + diameter);
      ctx.lineTo(x + radius, y + diameter);
      ctx.quadraticCurveTo(x, y + diameter, x, y + diameter - radius);
      ctx.lineTo(x, y + radius);
      ctx.quadraticCurveTo(x, y, x + radius, y);
    }
  }
  ctx.closePath();
}

function computeRmsLevel(analyser: AnalyserNode | null, buffer: Float32Array<ArrayBuffer>): number {
  if (!analyser) return 0;
  analyser.getFloatTimeDomainData(buffer);
  let sumSquares = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    const sample = buffer[i];
    sumSquares += sample * sample;
  }
  const rms = Math.sqrt(sumSquares / buffer.length);
  return Math.min(1, rms * 3.4);
}

interface ElectronDesktopTrackConstraints {
  mandatory: {
    chromeMediaSource: 'desktop';
    chromeMediaSourceId?: string;
    minWidth?: number;
    maxWidth?: number;
    minHeight?: number;
    maxHeight?: number;
    maxFrameRate?: number;
  };
}

export interface UseRecorderResult {
  state: RecorderState;
  isElectron: boolean;
  isPreparing: boolean;
  elapsedSeconds: number;
  activeSourceName: string | null;
  hasWebcam: boolean;
  hasMic: boolean;
  hasSystemAudio: boolean;
  micMuted: boolean;
  systemAudioMuted: boolean;
  audioLevels: AudioLevels;
  pipConfig: PipLayoutConfig;
  pipConfigRef: React.MutableRefObject<PipLayoutConfig>;
  watermarkConfig: WatermarkConfig;
  availableFormats: AvailableVideoFormat[];
  selectedFormat: AvailableVideoFormat;
  previewCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  recordedAsset: RecordedAsset | null;
  errorMessage: string | null;
  noticeMessage: string | null;
  prepareCapture: (desktopSource?: DesktopSource) => Promise<boolean>;
  startRecording: () => Promise<void>;
  pauseRecording: () => void;
  resumeRecording: () => void;
  stopRecording: () => void;
  recordAgain: () => void;
  stopPreview: () => void;
  downloadRecording: () => void;
  setSelectedFormatId: (id: VideoFormatId) => void;
  setCameraShape: (shape: CameraShape) => void;
  setCameraSize: (size: CameraSize) => void;
  setCameraCorner: (corner: Exclude<CameraCorner, 'custom'>) => void;
  setCameraCustomPosition: (x: number, y: number) => void;
  toggleCameraVisible: () => void;
  toggleWatermarkEnabled: () => void;
  setWatermarkMode: (mode: WatermarkMode) => void;
  setWatermarkText: (text: string) => void;
  setWatermarkImage: (dataUrl: string, name: string) => void;
  clearWatermarkImage: () => void;
  setWatermarkCorner: (corner: WatermarkCorner) => void;
  setWatermarkOpacity: (opacity: number) => void;
  toggleMicMuted: () => void;
  toggleSystemAudioMuted: () => void;
  clearError: () => void;
}

export function useRecorder(): UseRecorderResult {
  const isElectron =
    typeof window !== 'undefined' && Boolean(window.desktopAPI?.isElectron);

  const availableFormats = useMemo(() => probeAvailableFormats(), []);
  const [selectedFormatId, setSelectedFormatIdState] = useState<VideoFormatId>(() =>
    getDefaultFormatId(availableFormats)
  );

  const selectedFormat = useMemo(() => {
    return (
      availableFormats.find((f) => f.id === selectedFormatId) ??
      availableFormats.find((f) => f.supported) ??
      availableFormats[0]
    );
  }, [availableFormats, selectedFormatId]);

  const [state, setState] = useState<RecorderState>('idle');
  const [isPreparing, setIsPreparing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [activeSourceName, setActiveSourceName] = useState<string | null>(null);
  const [hasWebcam, setHasWebcam] = useState(false);
  const [hasMic, setHasMic] = useState(false);
  const [hasSystemAudio, setHasSystemAudio] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [systemAudioMuted, setSystemAudioMuted] = useState(false);
  const [audioLevels, setAudioLevels] = useState<AudioLevels>({ mic: 0, system: 0 });
  const [pipConfig, setPipConfig] = useState<PipLayoutConfig>(DEFAULT_PIP_CONFIG);
  const [watermarkConfig, setWatermarkConfig] = useState<WatermarkConfig>(
    DEFAULT_WATERMARK_CONFIG
  );
  const [recordedAsset, setRecordedAsset] = useState<RecordedAsset | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  // Refs read directly by the 30fps compositor loop so live layout & watermark updates never drop frames
  const pipConfigRef = useRef<PipLayoutConfig>(DEFAULT_PIP_CONFIG);
  const watermarkConfigRef = useRef<WatermarkConfig>(DEFAULT_WATERMARK_CONFIG);
  const watermarkImageRef = useRef<HTMLImageElement | null>(null);
  const selectedFormatRef = useRef<AvailableVideoFormat>(selectedFormat);
  const stateRef = useRef<RecorderState>('idle');
  const micMutedRef = useRef(false);
  const systemAudioMutedRef = useRef(false);

  // DOM & Offscreen canvas refs
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);

  // Media streams & Web Audio graph refs
  const screenStreamRef = useRef<MediaStream | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const micSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const sysSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const micGainNodeRef = useRef<GainNode | null>(null);
  const sysGainNodeRef = useRef<GainNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const sysAnalyserRef = useRef<AnalyserNode | null>(null);
  const silentOscRef = useRef<OscillatorNode | null>(null);

  // Recorder & loop handles
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const accumulatedDurationMsRef = useRef<number>(0);
  const segmentStartMsRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const lastCompositedMsRef = useRef<number>(0);
  const timerIntervalRef = useRef<number | null>(null);
  const meterIntervalRef = useRef<number | null>(null);
  const recordedAssetRef = useRef<RecordedAsset | null>(null);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    selectedFormatRef.current = selectedFormat;
  }, [selectedFormat]);

  useEffect(() => {
    recordedAssetRef.current = recordedAsset;
  }, [recordedAsset]);

  const stopTimer = useCallback(() => {
    if (timerIntervalRef.current !== null) {
      window.clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
  }, []);

  const startTimerTick = useCallback(() => {
    stopTimer();
    timerIntervalRef.current = window.setInterval(() => {
      const totalMs =
        accumulatedDurationMsRef.current + (Date.now() - segmentStartMsRef.current);
      setElapsedSeconds(Math.floor(totalMs / 1000));
    }, 200);
  }, [stopTimer]);

  const stopMeterLoop = useCallback(() => {
    if (meterIntervalRef.current !== null) {
      window.clearInterval(meterIntervalRef.current);
      meterIntervalRef.current = null;
    }
    setAudioLevels({ mic: 0, system: 0 });
  }, []);

  const stopCompositorLoop = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (fallbackTimerRef.current !== null) {
      window.clearInterval(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  }, []);

  const teardownAudioMixer = useCallback(() => {
    stopMeterLoop();
    try {
      silentOscRef.current?.stop();
    } catch {
      // Oscillator already stopped
    }
    silentOscRef.current = null;
    micSourceNodeRef.current?.disconnect();
    sysSourceNodeRef.current?.disconnect();
    micGainNodeRef.current?.disconnect();
    sysGainNodeRef.current?.disconnect();
    micAnalyserRef.current?.disconnect();
    sysAnalyserRef.current?.disconnect();

    micSourceNodeRef.current = null;
    sysSourceNodeRef.current = null;
    micGainNodeRef.current = null;
    sysGainNodeRef.current = null;
    micAnalyserRef.current = null;
    sysAnalyserRef.current = null;
    audioDestRef.current = null;

    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
  }, [stopMeterLoop]);

  const stopAllStreams = useCallback(() => {
    stopCompositorLoop();
    teardownAudioMixer();

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      screenStreamRef.current = null;
    }

    if (camStreamRef.current) {
      camStreamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      camStreamRef.current = null;
    }

    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
    if (camVideoRef.current) {
      camVideoRef.current.srcObject = null;
    }

    setActiveSourceName(null);
    setHasWebcam(false);
    setHasMic(false);
    setHasSystemAudio(false);
  }, [stopCompositorLoop, teardownAudioMixer]);

  /**
   * Build or rebuild the single AudioContext mixer graph combining
   * microphone audio (camStream) and system/tab audio (screenStream).
   */
  const setupAudioMixer = useCallback(
    (screenStream: MediaStream | null, camStream: MediaStream | null) => {
      teardownAudioMixer();

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;

      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => undefined);
      }

      const destination = ctx.createMediaStreamDestination();

      // Keep destination stream continuously clocked even if both inputs are muted
      const silentOsc = ctx.createOscillator();
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;
      silentOsc.connect(silentGain);
      silentGain.connect(destination);
      silentOsc.start();
      silentOscRef.current = silentOsc;

      let micConnected = false;
      let sysConnected = false;

      if (camStream && camStream.getAudioTracks().length > 0) {
        const micOnlyStream = new MediaStream(camStream.getAudioTracks());
        const micSource = ctx.createMediaStreamSource(micOnlyStream);
        const micGain = ctx.createGain();
        const micAnalyser = ctx.createAnalyser();
        micAnalyser.fftSize = 256;
        micGain.gain.value = micMutedRef.current ? 0 : 1;

        micSource.connect(micGain);
        micGain.connect(micAnalyser);
        micAnalyser.connect(destination);

        micSourceNodeRef.current = micSource;
        micGainNodeRef.current = micGain;
        micAnalyserRef.current = micAnalyser;
        micConnected = true;
      }

      if (screenStream && screenStream.getAudioTracks().length > 0) {
        const sysOnlyStream = new MediaStream(screenStream.getAudioTracks());
        const sysSource = ctx.createMediaStreamSource(sysOnlyStream);
        const sysGain = ctx.createGain();
        const sysAnalyser = ctx.createAnalyser();
        sysAnalyser.fftSize = 256;
        sysGain.gain.value = systemAudioMutedRef.current ? 0 : 1;

        sysSource.connect(sysGain);
        sysGain.connect(sysAnalyser);
        sysAnalyser.connect(destination);

        sysSourceNodeRef.current = sysSource;
        sysGainNodeRef.current = sysGain;
        sysAnalyserRef.current = sysAnalyser;
        sysConnected = true;
      }

      audioContextRef.current = ctx;
      audioDestRef.current = destination;
      setHasMic(micConnected);
      setHasSystemAudio(sysConnected);

      const micBuf = new Float32Array(new ArrayBuffer(256 * 4));
      const sysBuf = new Float32Array(new ArrayBuffer(256 * 4));

      meterIntervalRef.current = window.setInterval(() => {
        const micLevel = micMutedRef.current
          ? 0
          : computeRmsLevel(micAnalyserRef.current, micBuf);
        const sysLevel = systemAudioMutedRef.current
          ? 0
          : computeRmsLevel(sysAnalyserRef.current, sysBuf);
        setAudioLevels({ mic: micLevel, system: sysLevel });
      }, 65);
    },
    [teardownAudioMixer]
  );

  /**
   * Draw one complete 1920x1080 composited frame onto the offscreen canvas
   * (screen + optional watermark + mirrored webcam PiP) and mirror it onto the preview canvas.
   */
  const renderCompositeFrame = useCallback(() => {
    let offscreen = offscreenCanvasRef.current;
    if (!offscreen) {
      offscreen = document.createElement('canvas');
      offscreen.width = CANVAS_WIDTH;
      offscreen.height = CANVAS_HEIGHT;
      offscreenCanvasRef.current = offscreen;
    }

    const ctx = offscreen.getContext('2d', { alpha: false });
    if (!ctx) return;

    // 1. Clean studio letterbox fill (#020617)
    ctx.fillStyle = CANVAS_LETTERBOX_COLOR;
    ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    // 2. Render screen video preserving aspect ratio
    const screenVideo = screenVideoRef.current;
    if (
      screenVideo &&
      screenVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      screenVideo.videoWidth > 0 &&
      screenVideo.videoHeight > 0
    ) {
      const srcW = screenVideo.videoWidth;
      const srcH = screenVideo.videoHeight;
      const scale = Math.min(CANVAS_WIDTH / srcW, CANVAS_HEIGHT / srcH);
      const drawW = srcW * scale;
      const drawH = srcH * scale;
      const offsetX = (CANVAS_WIDTH - drawW) / 2;
      const offsetY = (CANVAS_HEIGHT - drawH) / 2;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(screenVideo, offsetX, offsetY, drawW, drawH);
    }

    // 3. Render optional Video Watermark (live ref-driven, zero frame drops)
    const wm = watermarkConfigRef.current;
    if (wm.enabled) {
      ctx.save();
      ctx.globalAlpha = Math.max(0.15, Math.min(1, wm.opacity));

      if (
        wm.mode === 'image' &&
        watermarkImageRef.current &&
        watermarkImageRef.current.complete &&
        watermarkImageRef.current.naturalWidth > 0
      ) {
        const img = watermarkImageRef.current;
        const maxW = 240;
        const maxH = 92;
        const ratio = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
        const drawW = Math.round(img.naturalWidth * ratio);
        const drawH = Math.round(img.naturalHeight * ratio);

        const x =
          wm.corner === 'top-right' || wm.corner === 'bottom-right'
            ? CANVAS_WIDTH - drawW - WATERMARK_MARGIN
            : WATERMARK_MARGIN;
        const y =
          wm.corner === 'bottom-left' || wm.corner === 'bottom-right'
            ? CANVAS_HEIGHT - drawH - WATERMARK_MARGIN
            : WATERMARK_MARGIN;

        ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
        ctx.shadowBlur = 12;
        ctx.shadowOffsetX = 0;
        ctx.shadowOffsetY = 3;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, x, y, drawW, drawH);
      } else {
        const label = wm.text.trim();
        if (label.length > 0) {
          ctx.font = '600 32px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
          ctx.textBaseline = 'middle';
          const textMetrics = ctx.measureText(label);
          const padX = 20;
          const boxW = Math.ceil(textMetrics.width) + padX * 2;
          const boxH = 54;

          const x =
            wm.corner === 'top-right' || wm.corner === 'bottom-right'
              ? CANVAS_WIDTH - boxW - WATERMARK_MARGIN
              : WATERMARK_MARGIN;
          const y =
            wm.corner === 'bottom-left' || wm.corner === 'bottom-right'
              ? CANVAS_HEIGHT - boxH - WATERMARK_MARGIN
              : WATERMARK_MARGIN;

          // Subtle broadcast translucent plate for contrast on both bright & dark screens
          ctx.fillStyle = 'rgba(15, 23, 42, 0.58)';
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(x, y, boxW, boxH, 10);
          } else {
            ctx.rect(x, y, boxW, boxH);
          }
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = '#F8FAFC';
          ctx.shadowColor = 'rgba(2, 6, 23, 0.7)';
          ctx.shadowBlur = 6;
          ctx.shadowOffsetY = 1;
          ctx.fillText(label, x + padX, y + boxH / 2 + 1);
        }
      }
      ctx.restore();
    }

    // 4. Render Picture-in-Picture webcam overlay reading live ref config
    const cfg = pipConfigRef.current;
    const camVideo = camVideoRef.current;
    if (
      cfg.visible &&
      camVideo &&
      camVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
      camVideo.videoWidth > 0 &&
      camVideo.videoHeight > 0
    ) {
      const { x, y, diameter } = resolvePipRect(cfg);
      const camW = camVideo.videoWidth;
      const camH = camVideo.videoHeight;
      const cropSide = Math.min(camW, camH);
      const sx = (camW - cropSide) / 2;
      const sy = (camH - cropSide) / 2;

      // Drop shadow pass (drawn outside clip path so shadow radiates cleanly)
      ctx.save();
      ctx.shadowColor = 'rgba(2, 6, 23, 0.68)';
      ctx.shadowBlur = 28;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 10;
      ctx.fillStyle = '#0F172A';
      tracePipPath(ctx, cfg.shape, x, y, diameter);
      ctx.fill();
      ctx.restore();

      // Clipped & horizontally mirrored 1:1 webcam draw pass
      ctx.save();
      tracePipPath(ctx, cfg.shape, x, y, diameter);
      ctx.clip();
      ctx.translate(x + diameter, y);
      ctx.scale(-1, 1);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(camVideo, sx, sy, cropSide, cropSide, 0, 0, diameter, diameter);
      ctx.restore();

      // Crisp 3px white border pass
      ctx.save();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#FFFFFF';
      tracePipPath(ctx, cfg.shape, x, y, diameter);
      ctx.stroke();
      ctx.restore();
    }

    // 5. Blit composed 1080p frame onto the visible studio stage canvas
    const previewCanvas = previewCanvasRef.current;
    if (previewCanvas) {
      if (previewCanvas.width !== CANVAS_WIDTH || previewCanvas.height !== CANVAS_HEIGHT) {
        previewCanvas.width = CANVAS_WIDTH;
        previewCanvas.height = CANVAS_HEIGHT;
      }
      const pCtx = previewCanvas.getContext('2d', { alpha: false });
      if (pCtx) {
        pCtx.drawImage(offscreen, 0, 0);
      }
    }

    lastCompositedMsRef.current = performance.now();
  }, []);

  const startCompositorLoop = useCallback(() => {
    stopCompositorLoop();
    lastCompositedMsRef.current = 0;

    const tick = (now: number) => {
      if (now - lastCompositedMsRef.current >= FRAME_INTERVAL_MS - 1.5) {
        renderCompositeFrame();
      }
      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    rafIdRef.current = window.requestAnimationFrame(tick);

    // Background tab heartbeat: keeps 30fps compositor alive when user focuses another app/tab
    fallbackTimerRef.current = window.setInterval(() => {
      const now = performance.now();
      if (document.hidden || now - lastCompositedMsRef.current > FRAME_INTERVAL_MS * 1.6) {
        renderCompositeFrame();
      }
    }, Math.round(FRAME_INTERVAL_MS));
  }, [renderCompositeFrame, stopCompositorLoop]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === 'inactive') return;

    if (recorder.state === 'recording') {
      accumulatedDurationMsRef.current += Date.now() - segmentStartMsRef.current;
    }

    stopTimer();
    try {
      recorder.stop();
    } catch {
      // Ignore if already finalized
    }
  }, [stopTimer]);

  const pauseRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== 'recording') return;

    if (typeof recorder.pause !== 'function') {
      setErrorMessage('Pause is not supported by this browser media recorder.');
      return;
    }

    try {
      recorder.pause();
      accumulatedDurationMsRef.current += Date.now() - segmentStartMsRef.current;
      stopTimer();
      setElapsedSeconds(Math.floor(accumulatedDurationMsRef.current / 1000));
      setState('paused');
    } catch {
      setErrorMessage('Could not pause the active recording.');
    }
  }, [stopTimer]);

  const resumeRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== 'paused') return;

    if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
      void audioContextRef.current.resume().catch(() => undefined);
    }

    try {
      recorder.resume();
      segmentStartMsRef.current = Date.now();
      setState('recording');
      startTimerTick();
    } catch {
      setErrorMessage('Could not resume the paused recording.');
    }
  }, [startTimerTick]);

  const attachHiddenVideo = async (
    ref: React.MutableRefObject<HTMLVideoElement | null>,
    stream: MediaStream
  ) => {
    if (!ref.current) {
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.autoplay = true;
      ref.current = video;
    }
    const videoEl = ref.current;
    videoEl.srcObject = stream;
    try {
      await videoEl.play();
    } catch {
      // Autoplay will kick in on first frame if metadata still loading
    }
  };

  /**
   * Acquire screen (via Electron desktopSource or Web getDisplayMedia) and webcam/mic streams,
   * start the Web Audio mixer and 1080p 30fps compositor, and transition to live preview.
   */
  const prepareCapture = useCallback(
    async (desktopSource?: DesktopSource): Promise<boolean> => {
      setErrorMessage(null);
      setNoticeMessage(null);
      setIsPreparing(true);

      try {
        // 1. Capture screen video + system/tab audio
        let nextScreenStream: MediaStream;
        let sourceLabel = 'Shared Screen';

        if (isElectron && desktopSource) {
          sourceLabel = desktopSource.name;
          const videoConstraints: ElectronDesktopTrackConstraints = {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: desktopSource.id,
              minWidth: 1280,
              maxWidth: 3840,
              minHeight: 720,
              maxHeight: 2160,
              maxFrameRate: TARGET_FPS,
            },
          };

          const audioConstraints: ElectronDesktopTrackConstraints = {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: desktopSource.id,
            },
          };

          try {
            nextScreenStream = await navigator.mediaDevices.getUserMedia({
              video: videoConstraints as unknown as MediaTrackConstraints,
              audio: audioConstraints as unknown as MediaTrackConstraints,
            });
          } catch {
            nextScreenStream = await navigator.mediaDevices.getUserMedia({
              video: videoConstraints as unknown as MediaTrackConstraints,
              audio: false,
            });
          }
        } else {
          if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
            throw new Error(
              'Screen capture is not supported in this browser. Open StudioCast in Chrome, Edge, Firefox, or the desktop app.'
            );
          }

          nextScreenStream = await navigator.mediaDevices.getDisplayMedia({
            video: {
              width: { ideal: CANVAS_WIDTH },
              height: { ideal: CANVAS_HEIGHT },
              frameRate: { ideal: TARGET_FPS, max: TARGET_FPS },
            },
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          });

          const videoTrack = nextScreenStream.getVideoTracks()[0];
          if (videoTrack?.label) {
            sourceLabel = videoTrack.label;
          }
        }

        // Stop previous screen tracks if swapping source
        if (screenStreamRef.current) {
          screenStreamRef.current.getTracks().forEach((t) => {
            t.onended = null;
            t.stop();
          });
        }
        screenStreamRef.current = nextScreenStream;
        setActiveSourceName(sourceLabel);

        // Handle native OS / browser "Stop Sharing" bar gracefully even while paused
        const screenTrack = nextScreenStream.getVideoTracks()[0];
        if (screenTrack) {
          screenTrack.onended = () => {
            if (stateRef.current === 'recording' || stateRef.current === 'paused') {
              setNoticeMessage('Screen sharing ended — your recording has been saved below.');
              stopRecording();
            } else if (stateRef.current === 'previewing') {
              stopAllStreams();
              setState('idle');
              setNoticeMessage('Screen sharing was stopped.');
            }
          };
        }

        await attachHiddenVideo(screenVideoRef, nextScreenStream);

        // 2. Capture front-facing webcam video + microphone audio (keep warm if already active)
        let activeCamStream = camStreamRef.current;
        const camAlive =
          activeCamStream &&
          activeCamStream.getTracks().some((t) => t.readyState === 'live');

        if (!camAlive) {
          try {
            activeCamStream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: 'user',
                width: { ideal: 1280 },
                height: { ideal: 720 },
                frameRate: { ideal: TARGET_FPS },
              },
              audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              },
            });
            camStreamRef.current = activeCamStream;
            setHasWebcam(activeCamStream.getVideoTracks().length > 0);
            await attachHiddenVideo(camVideoRef, activeCamStream);
          } catch {
            try {
              const micOnly = await navigator.mediaDevices.getUserMedia({
                video: false,
                audio: {
                  echoCancellation: true,
                  noiseSuppression: true,
                  autoGainControl: true,
                },
              });
              camStreamRef.current = micOnly;
              setHasWebcam(false);
              setNoticeMessage(
                'Camera unavailable — recording screen with microphone audio.'
              );
            } catch {
              camStreamRef.current = null;
              setHasWebcam(false);
              setNoticeMessage(
                'Camera and microphone unavailable — capturing screen stream only.'
              );
            }
          }
        } else {
          setHasWebcam(activeCamStream!.getVideoTracks().length > 0);
        }

        // 3. Configure Web Audio mixer & start 30fps compositor
        setupAudioMixer(screenStreamRef.current, camStreamRef.current);
        startCompositorLoop();

        if (recordedAssetRef.current) {
          URL.revokeObjectURL(recordedAssetRef.current.url);
          setRecordedAsset(null);
        }

        setElapsedSeconds(0);
        setState('previewing');
        return true;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to start screen capture.';
        if (
          err instanceof DOMException &&
          (err.name === 'NotAllowedError' || err.name === 'AbortError')
        ) {
          setErrorMessage(
            'Screen sharing permission was cancelled or denied. Choose a screen or window to begin.'
          );
        } else {
          setErrorMessage(message);
        }
        return false;
      } finally {
        setIsPreparing(false);
      }
    },
    [isElectron, setupAudioMixer, startCompositorLoop, stopAllStreams, stopRecording]
  );

  const startRecording = useCallback(async () => {
    setErrorMessage(null);
    setNoticeMessage(null);

    if (!screenStreamRef.current || stateRef.current === 'idle') {
      const ok = await prepareCapture();
      if (!ok) return;
    }

    if (audioContextRef.current && audioContextRef.current.state === 'suspended') {
      await audioContextRef.current.resume().catch(() => undefined);
    }

    renderCompositeFrame();
    const offscreen = offscreenCanvasRef.current;
    if (!offscreen) {
      setErrorMessage('Canvas compositor is not ready.');
      return;
    }

    const canvasStream = offscreen.captureStream(TARGET_FPS);
    const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    if (audioDestRef.current) {
      combinedTracks.push(...audioDestRef.current.stream.getAudioTracks());
    }

    const combinedStream = new MediaStream(combinedTracks);
    const activeFormat = selectedFormatRef.current;
    const chosenMime = activeFormat.resolvedMimeType ?? 'video/webm';

    recordedChunksRef.current = [];
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        mimeType: chosenMime,
        videoBitsPerSecond: VIDEO_BITRATE_BPS,
        audioBitsPerSecond: AUDIO_BITRATE_BPS,
      });
    } catch {
      recorder = new MediaRecorder(combinedStream);
    }

    recorder.ondataavailable = (event: BlobEvent) => {
      if (event.data && event.data.size > 0) {
        recordedChunksRef.current.push(event.data);
      }
    };

    recorder.onerror = () => {
      setErrorMessage('Recording encountered an encoder error and stopped.');
      stopTimer();
      setState('previewing');
    };

    recorder.onstop = () => {
      stopTimer();
      const durationSec = Math.max(
        1,
        Math.round(accumulatedDurationMsRef.current / 1000)
      );
      const finalMime = recorder.mimeType || chosenMime || 'video/webm';
      const resolvedExt: 'mp4' | 'webm' | 'mkv' = finalMime.includes('mp4')
        ? 'mp4'
        : finalMime.includes('matroska')
        ? 'mkv'
        : activeFormat.extension;

      const blob = new Blob(recordedChunksRef.current, { type: finalMime });
      const url = URL.createObjectURL(blob);
      const filename = formatTimestampFilename(new Date(), resolvedExt);

      if (recordedAssetRef.current) {
        URL.revokeObjectURL(recordedAssetRef.current.url);
      }

      setRecordedAsset({
        url,
        blob,
        sizeBytes: blob.size,
        durationSec,
        mimeType: finalMime,
        extension: resolvedExt,
        formatLabel: activeFormat.shortLabel,
        filename,
      });
      setState('review');
    };

    mediaRecorderRef.current = recorder;
    accumulatedDurationMsRef.current = 0;
    segmentStartMsRef.current = Date.now();
    setElapsedSeconds(0);
    setState('recording');

    recorder.start(1000);
    startTimerTick();
  }, [prepareCapture, renderCompositeFrame, startTimerTick, stopTimer]);

  const recordAgain = useCallback(() => {
    setErrorMessage(null);
    setNoticeMessage(null);

    if (recordedAssetRef.current) {
      URL.revokeObjectURL(recordedAssetRef.current.url);
      setRecordedAsset(null);
    }

    accumulatedDurationMsRef.current = 0;
    setElapsedSeconds(0);

    const screenAlive =
      screenStreamRef.current &&
      screenStreamRef.current.getTracks().some((t) => t.kind === 'video' && t.readyState === 'live');

    if (screenAlive) {
      startCompositorLoop();
      setState('previewing');
    } else {
      stopAllStreams();
      setState('idle');
    }
  }, [startCompositorLoop, stopAllStreams]);

  const stopPreview = useCallback(() => {
    stopTimer();
    stopAllStreams();
    accumulatedDurationMsRef.current = 0;
    setElapsedSeconds(0);
    setState('idle');
  }, [stopAllStreams, stopTimer]);

  const downloadRecording = useCallback(() => {
    const asset = recordedAssetRef.current;
    if (!asset) return;
    const anchor = document.createElement('a');
    anchor.href = asset.url;
    anchor.download = asset.filename;
    anchor.style.display = 'none';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }, []);

  const setSelectedFormatId = useCallback(
    (id: VideoFormatId) => {
      if (stateRef.current === 'recording' || stateRef.current === 'paused') return;
      const target = availableFormats.find((f) => f.id === id);
      if (target && target.supported) {
        setSelectedFormatIdState(id);
      }
    },
    [availableFormats]
  );

  // Live mid-recording PiP controls
  const updatePipConfig = useCallback(
    (updater: (prev: PipLayoutConfig) => PipLayoutConfig) => {
      const next = updater(pipConfigRef.current);
      pipConfigRef.current = next;
      setPipConfig(next);
    },
    []
  );

  const setCameraShape = useCallback(
    (shape: CameraShape) => {
      updatePipConfig((prev) => ({ ...prev, shape }));
    },
    [updatePipConfig]
  );

  const setCameraSize = useCallback(
    (size: CameraSize) => {
      updatePipConfig((prev) => ({ ...prev, size }));
    },
    [updatePipConfig]
  );

  const setCameraCorner = useCallback(
    (corner: Exclude<CameraCorner, 'custom'>) => {
      updatePipConfig((prev) => ({ ...prev, corner }));
    },
    [updatePipConfig]
  );

  const setCameraCustomPosition = useCallback(
    (x: number, y: number) => {
      updatePipConfig((prev) => ({
        ...prev,
        corner: 'custom',
        customX: x,
        customY: y,
      }));
    },
    [updatePipConfig]
  );

  const toggleCameraVisible = useCallback(() => {
    updatePipConfig((prev) => ({ ...prev, visible: !prev.visible }));
  }, [updatePipConfig]);

  // Live mid-recording Watermark controls (strictly optional, off by default)
  const updateWatermarkConfig = useCallback(
    (updater: (prev: WatermarkConfig) => WatermarkConfig) => {
      const next = updater(watermarkConfigRef.current);
      watermarkConfigRef.current = next;
      setWatermarkConfig(next);
    },
    []
  );

  const toggleWatermarkEnabled = useCallback(() => {
    updateWatermarkConfig((prev) => ({ ...prev, enabled: !prev.enabled }));
  }, [updateWatermarkConfig]);

  const setWatermarkMode = useCallback(
    (mode: WatermarkMode) => {
      updateWatermarkConfig((prev) => ({ ...prev, mode }));
    },
    [updateWatermarkConfig]
  );

  const setWatermarkText = useCallback(
    (text: string) => {
      updateWatermarkConfig((prev) => ({ ...prev, text }));
    },
    [updateWatermarkConfig]
  );

  const setWatermarkImage = useCallback(
    (dataUrl: string, name: string) => {
      const img = new window.Image();
      img.onload = () => {
        watermarkImageRef.current = img;
      };
      img.src = dataUrl;
      updateWatermarkConfig((prev) => ({
        ...prev,
        enabled: true,
        mode: 'image',
        imageDataUrl: dataUrl,
        imageName: name,
      }));
    },
    [updateWatermarkConfig]
  );

  const clearWatermarkImage = useCallback(() => {
    watermarkImageRef.current = null;
    updateWatermarkConfig((prev) => ({
      ...prev,
      imageDataUrl: null,
      imageName: null,
      mode: 'text',
    }));
  }, [updateWatermarkConfig]);

  const setWatermarkCorner = useCallback(
    (corner: WatermarkCorner) => {
      updateWatermarkConfig((prev) => ({ ...prev, corner }));
    },
    [updateWatermarkConfig]
  );

  const setWatermarkOpacity = useCallback(
    (opacity: number) => {
      updateWatermarkConfig((prev) => ({ ...prev, opacity }));
    },
    [updateWatermarkConfig]
  );

  const toggleMicMuted = useCallback(() => {
    const nextMuted = !micMutedRef.current;
    micMutedRef.current = nextMuted;
    setMicMuted(nextMuted);

    const ctx = audioContextRef.current;
    const gain = micGainNodeRef.current;
    if (ctx && gain) {
      gain.gain.setTargetAtTime(nextMuted ? 0 : 1, ctx.currentTime, 0.015);
    }
  }, []);

  const toggleSystemAudioMuted = useCallback(() => {
    const nextMuted = !systemAudioMutedRef.current;
    systemAudioMutedRef.current = nextMuted;
    setSystemAudioMuted(nextMuted);

    const ctx = audioContextRef.current;
    const gain = sysGainNodeRef.current;
    if (ctx && gain) {
      gain.gain.setTargetAtTime(nextMuted ? 0 : 1, ctx.currentTime, 0.015);
    }
  }, []);

  const clearError = useCallback(() => {
    setErrorMessage(null);
    setNoticeMessage(null);
  }, []);

  useEffect(() => {
    return () => {
      stopTimer();
      stopAllStreams();
      if (recordedAssetRef.current) {
        URL.revokeObjectURL(recordedAssetRef.current.url);
      }
    };
  }, [stopAllStreams, stopTimer]);

  return {
    state,
    isElectron,
    isPreparing,
    elapsedSeconds,
    activeSourceName,
    hasWebcam,
    hasMic,
    hasSystemAudio,
    micMuted,
    systemAudioMuted,
    audioLevels,
    pipConfig,
    pipConfigRef,
    watermarkConfig,
    availableFormats,
    selectedFormat,
    previewCanvasRef,
    recordedAsset,
    errorMessage,
    noticeMessage,
    prepareCapture,
    startRecording,
    pauseRecording,
    resumeRecording,
    stopRecording,
    recordAgain,
    stopPreview,
    downloadRecording,
    setSelectedFormatId,
    setCameraShape,
    setCameraSize,
    setCameraCorner,
    setCameraCustomPosition,
    toggleCameraVisible,
    toggleWatermarkEnabled,
    setWatermarkMode,
    setWatermarkText,
    setWatermarkImage,
    clearWatermarkImage,
    setWatermarkCorner,
    setWatermarkOpacity,
    toggleMicMuted,
    toggleSystemAudioMuted,
    clearError,
  };
}
