import React, { useCallback, useRef, useState } from 'react';
import {
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  AlertCircle,
  Camera,
  CameraOff,
  Circle,
  Download,
  Image as ImageIcon,
  Mic,
  MicOff,
  Monitor,
  Move,
  Pause,
  Play,
  RotateCcw,
  Square,
  Stamp,
  Trash2,
  Type,
  Upload,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { SourcePickerModal } from './components/SourcePickerModal';
import { useRecorder } from './hooks/useRecorder';
import type { DesktopSource } from './types/desktop';
import {
  CAMERA_SIZE_PX,
  CameraCorner,
  CameraShape,
  CameraSize,
  CANVAS_HEIGHT,
  CANVAS_WIDTH,
  resolvePipRect,
  WatermarkCorner,
  WatermarkMode,
} from './types/recorder';

function formatTimer(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const CORNER_OPTIONS: ReadonlyArray<{
  id: Exclude<CameraCorner, 'custom'>;
  label: string;
}> = [
  { id: 'top-left', label: 'Top Left' },
  { id: 'top-right', label: 'Top Right' },
  { id: 'bottom-left', label: 'Bottom Left' },
  { id: 'bottom-right', label: 'Bottom Right' },
];

const SIZE_OPTIONS: ReadonlyArray<{ id: CameraSize; label: string; px: number }> = [
  { id: 'small', label: 'Small', px: CAMERA_SIZE_PX.small },
  { id: 'medium', label: 'Medium', px: CAMERA_SIZE_PX.medium },
  { id: 'large', label: 'Large', px: CAMERA_SIZE_PX.large },
];

const WATERMARK_OPACITY_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0.35, label: '35%' },
  { value: 0.6, label: '60%' },
  { value: 0.75, label: '75%' },
  { value: 1, label: '100%' },
];

export default function App() {
  const { width } = useWindowDimensions();
  const isWideLayout = width >= 1024;

  const {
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
  } = useRecorder();

  const [sourceModalVisible, setSourceModalVisible] = useState(false);
  const [canvasCursor, setCanvasCursor] = useState<'default' | 'grab' | 'grabbing'>('default');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    offsetX: number;
    offsetY: number;
  }>({
    active: false,
    pointerId: -1,
    offsetX: 0,
    offsetY: 0,
  });

  const isMacDesktop =
    isElectron &&
    typeof window !== 'undefined' &&
    window.desktopAPI?.platform === 'darwin';

  const handleOpenSourceSelector = useCallback(() => {
    if (isElectron) {
      setSourceModalVisible(true);
    } else {
      void prepareCapture();
    }
  }, [isElectron, prepareCapture]);

  const handleSelectDesktopSource = useCallback(
    (source: DesktopSource) => {
      setSourceModalVisible(false);
      void prepareCapture(source);
    },
    [prepareCapture]
  );

  const handlePrimaryRecordAction = useCallback(() => {
    if (state === 'recording' || state === 'paused') {
      stopRecording();
      return;
    }
    if (state === 'review') {
      recordAgain();
      return;
    }
    if (state === 'idle') {
      if (isElectron) {
        setSourceModalVisible(true);
      } else {
        void startRecording();
      }
      return;
    }
    void startRecording();
  }, [isElectron, recordAgain, startRecording, state, stopRecording]);

  const handleWatermarkFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setWatermarkImage(reader.result, file.name);
        }
      };
      reader.readAsDataURL(file);
      event.target.value = '';
    },
    [setWatermarkImage]
  );

  // Convert pointer event into 1920x1080 canvas coordinates
  const getCanvasPoint = (
    event: React.PointerEvent<HTMLCanvasElement>
  ): { x: number; y: number } | null => {
    const canvas = previewCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: ((event.clientX - rect.left) / rect.width) * CANVAS_WIDTH,
      y: ((event.clientY - rect.top) / rect.height) * CANVAS_HEIGHT,
    };
  };

  const isPointInsidePip = (px: number, py: number): boolean => {
    const cfg = pipConfigRef.current;
    if (!cfg.visible || !hasWebcam) return false;
    const { x, y, diameter } = resolvePipRect(cfg);
    if (cfg.shape === 'circle') {
      const r = diameter / 2;
      const cx = x + r;
      const cy = y + r;
      const dx = px - cx;
      const dy = py - cy;
      return dx * dx + dy * dy <= r * r;
    }
    return px >= x && px <= x + diameter && py >= y && py <= y + diameter;
  };

  const handleCanvasPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const point = getCanvasPoint(event);
    if (!point) return;

    if (isPointInsidePip(point.x, point.y)) {
      const rect = resolvePipRect(pipConfigRef.current);
      dragStateRef.current = {
        active: true,
        pointerId: event.pointerId,
        offsetX: point.x - rect.x,
        offsetY: point.y - rect.y,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      setCanvasCursor('grabbing');
    }
  };

  const handleCanvasPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const point = getCanvasPoint(event);
    if (!point) return;

    if (dragStateRef.current.active && dragStateRef.current.pointerId === event.pointerId) {
      const { diameter } = resolvePipRect(pipConfigRef.current);
      const margin = 24;
      const nextX = Math.max(
        margin,
        Math.min(CANVAS_WIDTH - diameter - margin, point.x - dragStateRef.current.offsetX)
      );
      const nextY = Math.max(
        margin,
        Math.min(CANVAS_HEIGHT - diameter - margin, point.y - dragStateRef.current.offsetY)
      );
      setCameraCustomPosition(nextX, nextY);
      return;
    }

    const inside = isPointInsidePip(point.x, point.y);
    setCanvasCursor(inside ? 'grab' : 'default');
  };

  const handleCanvasPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragStateRef.current.active && dragStateRef.current.pointerId === event.pointerId) {
      dragStateRef.current.active = false;
      dragStateRef.current.pointerId = -1;
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore if pointer already released
      }
      const point = getCanvasPoint(event);
      setCanvasCursor(point && isPointInsidePip(point.x, point.y) ? 'grab' : 'default');
    }
  };

  const isRecording = state === 'recording';
  const isPaused = state === 'paused';
  const isSessionActive = isRecording || isPaused;
  const isLiveStage = state === 'previewing' || isRecording || isPaused;

  return (
    <SafeAreaView style={styles.root}>
      {/* Hidden native file picker for optional watermark logo upload */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/svg+xml,image/jpeg,image/webp"
        onChange={handleWatermarkFileChange}
        style={{ display: 'none' }}
      />

      {/* Top Studio Bar */}
      <View style={[styles.topBar, isMacDesktop && styles.topBarMacInset]}>
        <View style={styles.brandZone}>
          <Text style={styles.brandWordmark} numberOfLines={1}>
            StudioCast
          </Text>
        </View>

        <View style={styles.statusZone}>
          {isRecording ? (
            <View style={styles.liveRecReadout}>
              <span
                className="studiocast-rec-dot"
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: 999,
                  backgroundColor: '#EF4444',
                  display: 'inline-block',
                }}
              />
              <Text style={styles.recBadgeText}>REC</Text>
              <Text style={styles.timerSeparator}>·</Text>
              <Text style={styles.recTimerText}>{formatTimer(elapsedSeconds)}</Text>
            </View>
          ) : isPaused ? (
            <View style={styles.liveRecReadout}>
              <Pause size={13} color="#F59E0B" />
              <Text style={styles.pausedBadgeText}>PAUSED</Text>
              <Text style={styles.timerSeparator}>·</Text>
              <Text style={styles.recTimerText}>{formatTimer(elapsedSeconds)}</Text>
            </View>
          ) : (
            <View style={styles.specReadout}>
              <Text style={styles.specText}>1920×1080</Text>
              <Text style={styles.specDot}>·</Text>
              <Text style={styles.specText}>30 fps</Text>
              <Text style={styles.specDot}>·</Text>
              <Text style={styles.specText}>{selectedFormat.shortLabel}</Text>
            </View>
          )}
        </View>

        <View style={styles.topActionZone}>
          {state === 'review' ? (
            <TouchableOpacity
              onPress={recordAgain}
              style={styles.topActionButton}
              activeOpacity={0.8}
            >
              <RotateCcw size={14} color="#F8FAFC" />
              <Text style={styles.topActionLabel} numberOfLines={1}>
                Record Again
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={handleOpenSourceSelector}
              disabled={isSessionActive || isPreparing}
              style={[
                styles.topActionButton,
                (isSessionActive || isPreparing) && styles.buttonDisabled,
              ]}
              activeOpacity={0.8}
            >
              <Monitor size={14} color="#F8FAFC" />
              <Text style={styles.topActionLabel} numberOfLines={1}>
                {isLiveStage ? 'Change Source' : 'Select Source'}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Main Studio Workspace */}
      <ScrollView
        style={styles.workspaceScroll}
        contentContainerStyle={[
          styles.workspaceContent,
          isWideLayout ? styles.workspaceRow : styles.workspaceColumn,
        ]}
      >
        {/* Left / Dominant Stage Viewport */}
        <View style={styles.stageColumn}>
          {(errorMessage || noticeMessage) && (
            <View
              style={[
                styles.banner,
                errorMessage ? styles.bannerError : styles.bannerNotice,
              ]}
            >
              <AlertCircle
                size={16}
                color={errorMessage ? '#FCA5A5' : '#93C5FD'}
              />
              <Text
                style={[
                  styles.bannerText,
                  errorMessage ? styles.bannerTextError : styles.bannerTextNotice,
                ]}
              >
                {errorMessage ?? noticeMessage}
              </Text>
              <TouchableOpacity
                onPress={clearError}
                accessibilityLabel="Dismiss notification"
                style={styles.bannerDismiss}
              >
                <X size={14} color="#94A3B8" />
              </TouchableOpacity>
            </View>
          )}

          {/* 16:9 Studio Monitor Container */}
          <View style={styles.monitorFrame}>
            {state === 'idle' && (
              <View style={styles.standbyStage}>
                <View style={[styles.cornerMark, styles.cornerTL]} />
                <View style={[styles.cornerMark, styles.cornerTR]} />
                <View style={[styles.cornerMark, styles.cornerBL]} />
                <View style={[styles.cornerMark, styles.cornerBR]} />

                <View style={styles.standbyBody}>
                  <View style={styles.standbyIconWrap}>
                    <Video size={26} color="#E2E8F0" />
                  </View>
                  <Text style={styles.standbyTitle}>
                    Screen &amp; Webcam Picture-in-Picture Studio
                  </Text>
                  <Text style={styles.standbyDescription}>
                    Select a display or application window to compose a live 1080p
                    stream with your mirrored webcam overlay, optional watermark, and
                    mixed audio.
                  </Text>
                  <View style={styles.standbyActions}>
                    <TouchableOpacity
                      onPress={handleOpenSourceSelector}
                      disabled={isPreparing}
                      style={[
                        styles.primaryCta,
                        isPreparing && styles.buttonDisabled,
                      ]}
                      activeOpacity={0.85}
                    >
                      <Monitor size={16} color="#FFFFFF" />
                      <Text style={styles.primaryCtaText}>
                        {isPreparing
                          ? 'Connecting Sources…'
                          : 'Select Screen & Camera'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.standbyFootnote}>
                    100% local processing · {selectedFormat.label} · 6 Mbps
                  </Text>
                </View>
              </View>
            )}

            {isLiveStage && (
              <View style={styles.canvasWrapper}>
                <canvas
                  ref={previewCanvasRef}
                  width={CANVAS_WIDTH}
                  height={CANVAS_HEIGHT}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  style={{
                    width: '100%',
                    height: '100%',
                    display: 'block',
                    cursor: canvasCursor,
                    touchAction: 'none',
                  }}
                />

                {/* Live Recording or Paused Overlay Scrim */}
                {isRecording && (
                  <View style={styles.stageRecOverlay}>
                    <span
                      className="studiocast-rec-dot"
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 999,
                        backgroundColor: '#EF4444',
                        display: 'inline-block',
                      }}
                    />
                    <Text style={styles.stageRecText}>
                      REC {formatTimer(elapsedSeconds)}
                    </Text>
                  </View>
                )}

                {isPaused && (
                  <View style={styles.stagePausedOverlay}>
                    <Pause size={12} color="#F59E0B" />
                    <Text style={styles.stagePausedText}>
                      PAUSED {formatTimer(elapsedSeconds)}
                    </Text>
                  </View>
                )}

                {/* Subtle Drag Affordance Hint */}
                {hasWebcam &&
                  pipConfig.visible &&
                  (state === 'previewing' || isPaused) && (
                    <View style={styles.dragHintOverlay}>
                      <Move size={13} color="#CBD5E1" />
                      <Text style={styles.dragHintText}>
                        Drag camera bubble to reposition
                      </Text>
                    </View>
                  )}
              </View>
            )}

            {state === 'review' && recordedAsset && (
              <View style={styles.playerWrapper}>
                <video
                  src={recordedAsset.url}
                  controls
                  playsInline
                  style={{
                    width: '100%',
                    height: '100%',
                    display: 'block',
                    backgroundColor: '#020617',
                  }}
                />
              </View>
            )}
          </View>

          {/* Review Export Bar or Active Stage Footer */}
          {state === 'review' && recordedAsset ? (
            <View style={styles.reviewBar}>
              <View style={styles.reviewInfo}>
                <Text style={styles.reviewFilename} numberOfLines={1}>
                  {recordedAsset.filename}
                </Text>
                <View style={styles.reviewMetaRow}>
                  <Text style={styles.reviewMetaText}>
                    {formatTimer(recordedAsset.durationSec)}
                  </Text>
                  <Text style={styles.specDot}>·</Text>
                  <Text style={styles.reviewMetaText}>
                    {formatFileSize(recordedAsset.sizeBytes)}
                  </Text>
                  <Text style={styles.specDot}>·</Text>
                  <Text style={styles.reviewMetaText}>
                    1920×1080 {recordedAsset.extension.toUpperCase()}
                  </Text>
                </View>
              </View>

              <View style={styles.reviewActions}>
                <TouchableOpacity
                  onPress={recordAgain}
                  style={styles.secondaryButton}
                  activeOpacity={0.8}
                >
                  <RotateCcw size={15} color="#E2E8F0" />
                  <Text style={styles.secondaryButtonText}>Record Again</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={downloadRecording}
                  style={styles.downloadButton}
                  activeOpacity={0.85}
                >
                  <Download size={15} color="#FFFFFF" />
                  <Text style={styles.downloadButtonText}>
                    Download {recordedAsset.extension.toUpperCase()}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.stageFooter}>
              <Text style={styles.stageFooterText} numberOfLines={1}>
                {activeSourceName
                  ? `Source: ${activeSourceName}`
                  : 'No screen source connected'}
              </Text>
              <Text style={styles.stageFooterMeta}>
                {hasWebcam
                  ? pipConfig.visible
                    ? `Webcam PiP · ${CAMERA_SIZE_PX[pipConfig.size]}px ${
                        pipConfig.shape === 'circle' ? 'Circle' : 'Rounded'
                      }`
                    : 'Webcam Hidden'
                  : 'Screen Only'}
                {watermarkConfig.enabled ? ' · Watermark On' : ''}
              </Text>
            </View>
          )}
        </View>

        {/* Right / Studio Control Dock */}
        <View
          style={[
            styles.controlDock,
            isWideLayout ? styles.controlDockWide : styles.controlDockCompact,
          ]}
        >
          {/* Section 1: Transport & Output Format */}
          <View style={styles.dockSection}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Recording</Text>
              {isSessionActive && (
                <Text
                  style={[
                    styles.transportTimerInline,
                    isPaused && styles.transportTimerPaused,
                  ]}
                >
                  {isPaused ? 'Paused · ' : ''}
                  {formatTimer(elapsedSeconds)}
                </Text>
              )}
            </View>

            {isSessionActive ? (
              <View style={styles.transportSplitRow}>
                {isPaused ? (
                  <TouchableOpacity
                    onPress={resumeRecording}
                    style={[styles.transportHalfButton, styles.resumeButton]}
                    activeOpacity={0.85}
                    accessibilityLabel="Resume recording"
                  >
                    <Play size={15} color="#FFFFFF" fill="#FFFFFF" />
                    <Text style={styles.recordMainButtonText}>Resume</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    onPress={pauseRecording}
                    style={[styles.transportHalfButton, styles.pauseButton]}
                    activeOpacity={0.85}
                    accessibilityLabel="Pause recording"
                  >
                    <Pause size={15} color="#F8FAFC" />
                    <Text style={styles.recordMainButtonText}>Pause</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  onPress={stopRecording}
                  style={[styles.transportHalfButton, styles.recordMainButtonActive]}
                  activeOpacity={0.85}
                  accessibilityLabel="Stop recording"
                >
                  <Square size={14} color="#FFFFFF" fill="#FFFFFF" />
                  <Text style={styles.recordMainButtonText}>Stop</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                onPress={handlePrimaryRecordAction}
                disabled={isPreparing}
                style={[
                  styles.recordMainButton,
                  state === 'review'
                    ? styles.recordMainButtonNeutral
                    : styles.recordMainButtonReady,
                  isPreparing && styles.buttonDisabled,
                ]}
                activeOpacity={0.85}
              >
                {state === 'review' ? (
                  <>
                    <RotateCcw size={15} color="#F8FAFC" />
                    <Text style={styles.recordMainButtonText}>Record Again</Text>
                  </>
                ) : (
                  <>
                    <Circle size={15} color="#FFFFFF" fill="#FFFFFF" />
                    <Text style={styles.recordMainButtonText}>
                      {isPreparing ? 'Preparing…' : 'Start Recording'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            )}

            {state === 'previewing' && (
              <TouchableOpacity
                onPress={stopPreview}
                style={styles.disconnectButton}
                activeOpacity={0.8}
              >
                <Text style={styles.disconnectButtonText}>Stop Screen Preview</Text>
              </TouchableOpacity>
            )}

            {/* Video Output Format Selector */}
            <View style={styles.controlGroup}>
              <View style={styles.controlLabelRow}>
                <Text style={styles.controlLabel}>Output Format</Text>
                <Text style={styles.controlValueMono}>
                  .{selectedFormat.extension}
                </Text>
              </View>
              <View style={styles.formatGrid}>
                {availableFormats.map((fmt) => {
                  const active = fmt.id === selectedFormat.id;
                  const disabled = !fmt.supported || isSessionActive;
                  return (
                    <TouchableOpacity
                      key={fmt.id}
                      onPress={() => setSelectedFormatId(fmt.id)}
                      disabled={disabled}
                      style={[
                        styles.formatButton,
                        active && styles.formatButtonActive,
                        !fmt.supported && styles.formatButtonUnsupported,
                        isSessionActive && !active && styles.buttonDisabled,
                      ]}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.formatButtonText,
                          active && styles.formatButtonTextActive,
                          !fmt.supported && styles.formatButtonTextMuted,
                        ]}
                        numberOfLines={1}
                      >
                        {fmt.shortLabel}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>

          {/* Section 2: Live Camera Overlay Controls */}
          <View style={styles.dockSection}>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.sectionTitle}>Camera Overlay</Text>
              <TouchableOpacity
                onPress={toggleCameraVisible}
                style={[
                  styles.inlineToggle,
                  pipConfig.visible && styles.inlineToggleActive,
                ]}
                activeOpacity={0.8}
              >
                {pipConfig.visible ? (
                  <Camera size={14} color="#F8FAFC" />
                ) : (
                  <CameraOff size={14} color="#94A3B8" />
                )}
                <Text
                  style={[
                    styles.inlineToggleText,
                    pipConfig.visible && styles.inlineToggleTextActive,
                  ]}
                >
                  {pipConfig.visible ? 'Visible' : 'Hidden'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Camera Shape */}
            <View style={styles.controlGroup}>
              <Text style={styles.controlLabel}>Shape</Text>
              <View style={styles.segmentedRow}>
                {(
                  [
                    { id: 'circle', label: 'Circle' },
                    { id: 'rounded', label: 'Rounded' },
                  ] as ReadonlyArray<{ id: CameraShape; label: string }>
                ).map((item) => {
                  const active = pipConfig.shape === item.id;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      onPress={() => setCameraShape(item.id)}
                      style={[
                        styles.segmentedOption,
                        active && styles.segmentedOptionActive,
                      ]}
                      activeOpacity={0.8}
                    >
                      {item.id === 'circle' ? (
                        <Circle
                          size={13}
                          color={active ? '#F8FAFC' : '#94A3B8'}
                        />
                      ) : (
                        <Square
                          size={13}
                          color={active ? '#F8FAFC' : '#94A3B8'}
                        />
                      )}
                      <Text
                        style={[
                          styles.segmentedOptionText,
                          active && styles.segmentedOptionTextActive,
                        ]}
                      >
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Camera Size */}
            <View style={styles.controlGroup}>
              <View style={styles.controlLabelRow}>
                <Text style={styles.controlLabel}>Size</Text>
                <Text style={styles.controlValueMono}>
                  {CAMERA_SIZE_PX[pipConfig.size]} px
                </Text>
              </View>
              <View style={styles.segmentedRow}>
                {SIZE_OPTIONS.map((item) => {
                  const active = pipConfig.size === item.id;
                  return (
                    <TouchableOpacity
                      key={item.id}
                      onPress={() => setCameraSize(item.id)}
                      style={[
                        styles.segmentedOption,
                        active && styles.segmentedOptionActive,
                      ]}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.segmentedOptionText,
                          active && styles.segmentedOptionTextActive,
                        ]}
                      >
                        {item.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Corner Position Grid */}
            <View style={styles.controlGroup}>
              <View style={styles.controlLabelRow}>
                <Text style={styles.controlLabel}>Position</Text>
                <Text style={styles.controlSubtleNote}>
                  {pipConfig.corner === 'custom'
                    ? 'Custom (dragged)'
                    : 'Or drag on canvas'}
                </Text>
              </View>
              <View style={styles.cornerGrid}>
                {CORNER_OPTIONS.map((corner) => {
                  const active = pipConfig.corner === corner.id;
                  return (
                    <TouchableOpacity
                      key={corner.id}
                      onPress={() => setCameraCorner(corner.id)}
                      style={[
                        styles.cornerButton,
                        active && styles.cornerButtonActive,
                      ]}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.cornerButtonText,
                          active && styles.cornerButtonTextActive,
                        ]}
                      >
                        {corner.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          </View>

          {/* Section 3: Optional Video Watermark */}
          <View style={styles.dockSection}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Text style={styles.sectionTitle}>Watermark</Text>
                <Text style={styles.optionalTag}>Optional</Text>
              </View>
              <TouchableOpacity
                onPress={toggleWatermarkEnabled}
                style={[
                  styles.inlineToggle,
                  watermarkConfig.enabled && styles.inlineToggleActive,
                ]}
                activeOpacity={0.8}
                accessibilityLabel={
                  watermarkConfig.enabled ? 'Disable video watermark' : 'Enable video watermark'
                }
              >
                <Stamp
                  size={13}
                  color={watermarkConfig.enabled ? '#F8FAFC' : '#94A3B8'}
                />
                <Text
                  style={[
                    styles.inlineToggleText,
                    watermarkConfig.enabled && styles.inlineToggleTextActive,
                  ]}
                >
                  {watermarkConfig.enabled ? 'On' : 'Off'}
                </Text>
              </TouchableOpacity>
            </View>

            {watermarkConfig.enabled && (
              <View style={styles.watermarkControls}>
                {/* Mode: Text vs Logo */}
                <View style={styles.segmentedRow}>
                  {(
                    [
                      { id: 'text', label: 'Text' },
                      { id: 'image', label: 'Logo Image' },
                    ] as ReadonlyArray<{ id: WatermarkMode; label: string }>
                  ).map((item) => {
                    const active = watermarkConfig.mode === item.id;
                    return (
                      <TouchableOpacity
                        key={item.id}
                        onPress={() => setWatermarkMode(item.id)}
                        style={[
                          styles.segmentedOption,
                          active && styles.segmentedOptionActive,
                        ]}
                        activeOpacity={0.8}
                      >
                        {item.id === 'text' ? (
                          <Type
                            size={13}
                            color={active ? '#F8FAFC' : '#94A3B8'}
                          />
                        ) : (
                          <ImageIcon
                            size={13}
                            color={active ? '#F8FAFC' : '#94A3B8'}
                          />
                        )}
                        <Text
                          style={[
                            styles.segmentedOptionText,
                            active && styles.segmentedOptionTextActive,
                          ]}
                        >
                          {item.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {watermarkConfig.mode === 'text' ? (
                  <View style={styles.controlGroup}>
                    <Text style={styles.controlLabel}>Watermark Text</Text>
                    <TextInput
                      value={watermarkConfig.text}
                      onChangeText={setWatermarkText}
                      placeholder="Your name, brand, or URL"
                      placeholderTextColor="#64748B"
                      maxLength={42}
                      style={styles.textInput}
                    />
                  </View>
                ) : (
                  <View style={styles.controlGroup}>
                    <Text style={styles.controlLabel}>Logo File (PNG / SVG / JPG)</Text>
                    <View style={styles.uploadRow}>
                      <TouchableOpacity
                        onPress={() => fileInputRef.current?.click()}
                        style={styles.uploadButton}
                        activeOpacity={0.8}
                      >
                        <Upload size={14} color="#E2E8F0" />
                        <Text style={styles.uploadButtonText} numberOfLines={1}>
                          {watermarkConfig.imageName ?? 'Choose Logo Image'}
                        </Text>
                      </TouchableOpacity>
                      {watermarkConfig.imageDataUrl && (
                        <TouchableOpacity
                          onPress={clearWatermarkImage}
                          style={styles.removeLogoButton}
                          accessibilityLabel="Remove watermark logo"
                          activeOpacity={0.8}
                        >
                          <Trash2 size={14} color="#FCA5A5" />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                )}

                {/* Watermark Corner */}
                <View style={styles.controlGroup}>
                  <Text style={styles.controlLabel}>Placement</Text>
                  <View style={styles.cornerGrid}>
                    {CORNER_OPTIONS.map((corner) => {
                      const active = watermarkConfig.corner === corner.id;
                      return (
                        <TouchableOpacity
                          key={corner.id}
                          onPress={() =>
                            setWatermarkCorner(corner.id as WatermarkCorner)
                          }
                          style={[
                            styles.cornerButton,
                            active && styles.cornerButtonActive,
                          ]}
                          activeOpacity={0.8}
                        >
                          <Text
                            style={[
                              styles.cornerButtonText,
                              active && styles.cornerButtonTextActive,
                            ]}
                          >
                            {corner.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {/* Watermark Opacity */}
                <View style={styles.controlGroup}>
                  <View style={styles.controlLabelRow}>
                    <Text style={styles.controlLabel}>Opacity</Text>
                    <Text style={styles.controlValueMono}>
                      {Math.round(watermarkConfig.opacity * 100)}%
                    </Text>
                  </View>
                  <View style={styles.segmentedRow}>
                    {WATERMARK_OPACITY_OPTIONS.map((opt) => {
                      const active =
                        Math.abs(watermarkConfig.opacity - opt.value) < 0.05;
                      return (
                        <TouchableOpacity
                          key={opt.label}
                          onPress={() => setWatermarkOpacity(opt.value)}
                          style={[
                            styles.segmentedOption,
                            active && styles.segmentedOptionActive,
                          ]}
                          activeOpacity={0.8}
                        >
                          <Text
                            style={[
                              styles.segmentedOptionText,
                              active && styles.segmentedOptionTextActive,
                            ]}
                          >
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </View>
            )}
          </View>

          {/* Section 4: Web Audio API Mixer */}
          <View style={[styles.dockSection, styles.dockSectionLast]}>
            <Text style={styles.sectionTitle}>Audio Mixer</Text>

            {/* Microphone Channel */}
            <View style={styles.mixerChannel}>
              <View style={styles.mixerRow}>
                <View style={styles.mixerLabelGroup}>
                  <Text style={styles.mixerTitle}>Microphone</Text>
                  <Text style={styles.mixerStatus}>
                    {!isLiveStage
                      ? 'Echo cancellation on'
                      : !hasMic
                      ? 'No mic detected'
                      : micMuted
                      ? 'Muted'
                      : 'Active'}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={toggleMicMuted}
                  style={[styles.muteButton, micMuted && styles.muteButtonMuted]}
                  activeOpacity={0.8}
                  accessibilityLabel={
                    micMuted ? 'Unmute microphone' : 'Mute microphone'
                  }
                >
                  {micMuted ? (
                    <MicOff size={15} color="#FCA5A5" />
                  ) : (
                    <Mic size={15} color="#F8FAFC" />
                  )}
                  <Text
                    style={[
                      styles.muteButtonText,
                      micMuted && styles.muteButtonTextMuted,
                    ]}
                  >
                    {micMuted ? 'Muted' : 'On'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.meterTrack}>
                <View
                  style={[
                    styles.meterFill,
                    {
                      width: `${Math.round(audioLevels.mic * 100)}%`,
                      backgroundColor:
                        audioLevels.mic > 0.85 ? '#F59E0B' : '#22C55E',
                    },
                  ]}
                />
              </View>
            </View>

            {/* System / Tab Audio Channel */}
            <View style={styles.mixerChannel}>
              <View style={styles.mixerRow}>
                <View style={styles.mixerLabelGroup}>
                  <Text style={styles.mixerTitle}>System Audio</Text>
                  <Text style={styles.mixerStatus}>
                    {!isLiveStage
                      ? 'Captures tab or desktop sound'
                      : !hasSystemAudio
                      ? 'Not shared by source'
                      : systemAudioMuted
                      ? 'Muted'
                      : 'Active'}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={toggleSystemAudioMuted}
                  style={[
                    styles.muteButton,
                    systemAudioMuted && styles.muteButtonMuted,
                  ]}
                  activeOpacity={0.8}
                  accessibilityLabel={
                    systemAudioMuted
                      ? 'Unmute system audio'
                      : 'Mute system audio'
                  }
                >
                  {systemAudioMuted ? (
                    <VolumeX size={15} color="#FCA5A5" />
                  ) : (
                    <Volume2 size={15} color="#F8FAFC" />
                  )}
                  <Text
                    style={[
                      styles.muteButtonText,
                      systemAudioMuted && styles.muteButtonTextMuted,
                    ]}
                  >
                    {systemAudioMuted ? 'Muted' : 'On'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={styles.meterTrack}>
                <View
                  style={[
                    styles.meterFill,
                    {
                      width: `${Math.round(audioLevels.system * 100)}%`,
                      backgroundColor:
                        audioLevels.system > 0.85 ? '#F59E0B' : '#38BDF8',
                    },
                  ]}
                />
              </View>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Electron Visual Source Picker Modal */}
      <SourcePickerModal
        visible={sourceModalVisible}
        onClose={() => setSourceModalVisible(false)}
        onSelectSource={handleSelectDesktopSource}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    minHeight: '100%',
    backgroundColor: '#0F172A',
  },
  topBar: {
    height: 58,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 24,
    backgroundColor: '#0F172A',
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
  },
  topBarMacInset: {
    paddingLeft: 88,
  },
  brandZone: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
  },
  brandWordmark: {
    fontSize: 18,
    fontWeight: '700',
    color: '#F8FAFC',
    letterSpacing: -0.3,
    fontFamily: '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif',
  },
  statusZone: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  liveRecReadout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  recBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#EF4444',
    letterSpacing: 0.6,
  },
  pausedBadgeText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#F59E0B',
    letterSpacing: 0.6,
  },
  timerSeparator: {
    fontSize: 13,
    color: '#64748B',
  },
  recTimerText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#F8FAFC',
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontVariant: ['tabular-nums'],
  },
  specReadout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  specText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#94A3B8',
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontVariant: ['tabular-nums'],
  },
  specDot: {
    fontSize: 12,
    color: '#475569',
  },
  topActionZone: {
    flexShrink: 0,
    alignItems: 'flex-end',
  },
  topActionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
  },
  topActionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: '#F8FAFC',
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  workspaceScroll: {
    flex: 1,
  },
  workspaceContent: {
    flexGrow: 1,
    padding: 24,
    gap: 24,
    maxWidth: 1520,
    width: '100%',
    alignSelf: 'center',
  },
  workspaceRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  workspaceColumn: {
    flexDirection: 'column',
  },
  stageColumn: {
    flex: 1,
    minWidth: 0,
    gap: 14,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    borderWidth: 1,
  },
  bannerError: {
    backgroundColor: 'rgba(127, 29, 29, 0.25)',
    borderColor: 'rgba(239, 68, 68, 0.4)',
  },
  bannerNotice: {
    backgroundColor: 'rgba(30, 58, 138, 0.28)',
    borderColor: 'rgba(56, 189, 248, 0.32)',
  },
  bannerText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  bannerTextError: {
    color: '#FECACA',
  },
  bannerTextNotice: {
    color: '#DBEAFE',
  },
  bannerDismiss: {
    padding: 4,
  },
  monitorFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#020617',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    overflow: 'hidden',
    position: 'relative',
  },
  standbyStage: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
    position: 'relative',
  },
  cornerMark: {
    position: 'absolute',
    width: 18,
    height: 18,
    borderColor: '#334155',
  },
  cornerTL: {
    top: 20,
    left: 20,
    borderTopWidth: 1.5,
    borderLeftWidth: 1.5,
  },
  cornerTR: {
    top: 20,
    right: 20,
    borderTopWidth: 1.5,
    borderRightWidth: 1.5,
  },
  cornerBL: {
    bottom: 20,
    left: 20,
    borderBottomWidth: 1.5,
    borderLeftWidth: 1.5,
  },
  cornerBR: {
    bottom: 20,
    right: 20,
    borderBottomWidth: 1.5,
    borderRightWidth: 1.5,
  },
  standbyBody: {
    maxWidth: 480,
    alignItems: 'center',
    gap: 14,
  },
  standbyIconWrap: {
    width: 54,
    height: 54,
    borderRadius: 14,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 4,
  },
  standbyTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: '#F8FAFC',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  standbyDescription: {
    fontSize: 14,
    lineHeight: 22,
    color: '#94A3B8',
    textAlign: 'center',
  },
  standbyActions: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  primaryCta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#EF4444',
  },
  primaryCtaText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  standbyFootnote: {
    marginTop: 6,
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
  },
  canvasWrapper: {
    width: '100%',
    height: '100%',
    position: 'relative',
  },
  stageRecOverlay: {
    position: 'absolute',
    top: 14,
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: 'rgba(2, 6, 23, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.45)',
    pointerEvents: 'none',
  },
  stageRecText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#F8FAFC',
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontVariant: ['tabular-nums'],
  },
  stagePausedOverlay: {
    position: 'absolute',
    top: 14,
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: 'rgba(2, 6, 23, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.55)',
    pointerEvents: 'none',
  },
  stagePausedText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FDE68A',
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontVariant: ['tabular-nums'],
  },
  dragHintOverlay: {
    position: 'absolute',
    bottom: 14,
    left: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 6,
    backgroundColor: 'rgba(2, 6, 23, 0.72)',
    pointerEvents: 'none',
  },
  dragHintText: {
    fontSize: 12,
    color: '#CBD5E1',
  },
  playerWrapper: {
    width: '100%',
    height: '100%',
    backgroundColor: '#020617',
  },
  reviewBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
  },
  reviewInfo: {
    flex: 1,
    minWidth: 200,
    gap: 4,
  },
  reviewFilename: {
    fontSize: 14,
    fontWeight: '600',
    color: '#F8FAFC',
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
  },
  reviewMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  reviewMetaText: {
    fontSize: 12,
    color: '#94A3B8',
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontVariant: ['tabular-nums'],
  },
  reviewActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 15,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
  },
  secondaryButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#E2E8F0',
  },
  downloadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#EF4444',
  },
  downloadButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  stageFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 16,
    paddingHorizontal: 4,
  },
  stageFooterText: {
    flex: 1,
    fontSize: 13,
    color: '#94A3B8',
  },
  stageFooterMeta: {
    fontSize: 12,
    color: '#64748B',
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontVariant: ['tabular-nums'],
  },
  controlDock: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    overflow: 'hidden',
  },
  controlDockWide: {
    width: 336,
    flexShrink: 0,
  },
  controlDockCompact: {
    width: '100%',
  },
  dockSection: {
    padding: 18,
    gap: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  dockSectionLast: {
    borderBottomWidth: 0,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: '#F8FAFC',
    letterSpacing: -0.1,
  },
  optionalTag: {
    fontSize: 12,
    color: '#64748B',
  },
  transportTimerInline: {
    fontSize: 12,
    fontWeight: '600',
    color: '#EF4444',
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontVariant: ['tabular-nums'],
  },
  transportTimerPaused: {
    color: '#F59E0B',
  },
  transportSplitRow: {
    flexDirection: 'row',
    gap: 10,
  },
  transportHalfButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  pauseButton: {
    backgroundColor: '#334155',
    borderWidth: 1,
    borderColor: '#475569',
  },
  resumeButton: {
    backgroundColor: '#16A34A',
  },
  recordMainButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 10,
  },
  recordMainButtonReady: {
    backgroundColor: '#EF4444',
  },
  recordMainButtonActive: {
    backgroundColor: '#DC2626',
  },
  recordMainButtonNeutral: {
    backgroundColor: '#334155',
  },
  recordMainButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  disconnectButton: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    backgroundColor: '#0F172A',
  },
  disconnectButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#CBD5E1',
  },
  formatGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  formatButton: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 7,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
  },
  formatButtonActive: {
    backgroundColor: '#334155',
    borderColor: '#64748B',
  },
  formatButtonUnsupported: {
    opacity: 0.35,
  },
  formatButtonText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#94A3B8',
  },
  formatButtonTextActive: {
    color: '#F8FAFC',
    fontWeight: '600',
  },
  formatButtonTextMuted: {
    color: '#64748B',
  },
  inlineToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
  },
  inlineToggleActive: {
    backgroundColor: '#334155',
    borderColor: '#475569',
  },
  inlineToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
  },
  inlineToggleTextActive: {
    color: '#F8FAFC',
  },
  controlGroup: {
    gap: 8,
  },
  controlLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  controlLabel: {
    fontSize: 12,
    fontWeight: '500',
    color: '#CBD5E1',
  },
  controlValueMono: {
    fontSize: 12,
    color: '#94A3B8',
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontVariant: ['tabular-nums'],
  },
  controlSubtleNote: {
    fontSize: 11,
    color: '#64748B',
  },
  segmentedRow: {
    flexDirection: 'row',
    backgroundColor: '#0F172A',
    padding: 4,
    borderRadius: 9,
    gap: 4,
  },
  segmentedOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 6,
  },
  segmentedOptionActive: {
    backgroundColor: '#334155',
  },
  segmentedOptionText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#94A3B8',
  },
  segmentedOptionTextActive: {
    color: '#F8FAFC',
  },
  cornerGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  cornerButton: {
    width: '48%',
    flexGrow: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    alignItems: 'center',
  },
  cornerButtonActive: {
    backgroundColor: '#334155',
    borderColor: '#64748B',
  },
  cornerButtonText: {
    fontSize: 12,
    fontWeight: '500',
    color: '#94A3B8',
  },
  cornerButtonTextActive: {
    color: '#F8FAFC',
    fontWeight: '600',
  },
  watermarkControls: {
    gap: 12,
  },
  textInput: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: '#F8FAFC',
  },
  uploadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  uploadButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
  },
  uploadButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#E2E8F0',
  },
  removeLogoButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: 'rgba(127, 29, 29, 0.3)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.4)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mixerChannel: {
    gap: 9,
  },
  mixerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  mixerLabelGroup: {
    flex: 1,
    gap: 2,
  },
  mixerTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#E2E8F0',
  },
  mixerStatus: {
    fontSize: 12,
    color: '#94A3B8',
  },
  muteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    minWidth: 78,
    justifyContent: 'center',
  },
  muteButtonMuted: {
    backgroundColor: 'rgba(127, 29, 29, 0.35)',
    borderColor: 'rgba(239, 68, 68, 0.45)',
  },
  muteButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#F8FAFC',
  },
  muteButtonTextMuted: {
    color: '#FECACA',
  },
  meterTrack: {
    height: 6,
    width: '100%',
    borderRadius: 3,
    backgroundColor: '#0F172A',
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 3,
  },
});
