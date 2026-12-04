import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { AppWindow, Monitor, RefreshCw, ShieldAlert, X } from 'lucide-react';
import type { DesktopSource } from '../types/desktop';

type SourceFilter = 'all' | 'screen' | 'window';

export interface SourcePickerModalProps {
  visible: boolean;
  onClose: () => void;
  onSelectSource: (source: DesktopSource) => void;
}

export const SourcePickerModal: React.FC<SourcePickerModalProps> = ({
  visible,
  onClose,
  onSelectSource,
}) => {
  const [sources, setSources] = useState<DesktopSource[]>([]);
  const [filter, setFilter] = useState<SourceFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [screenPermissionDenied, setScreenPermissionDenied] = useState(false);

  const loadSources = useCallback(async () => {
    if (!window.desktopAPI) {
      setError('Desktop source API is only available in the Electron desktop app.');
      return;
    }

    setLoading(true);
    setError(null);
    setScreenPermissionDenied(false);

    try {
      const perms = await window.desktopAPI.checkPermissions();
      if (perms.screen === 'denied' || perms.screen === 'restricted') {
        setScreenPermissionDenied(true);
      }

      const fetched = await window.desktopAPI.getSources();
      setSources(fetched);

      setSelectedId((prev) => {
        if (prev && fetched.some((item) => item.id === prev)) {
          return prev;
        }
        return fetched[0]?.id ?? null;
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not enumerate displays and windows.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (visible) {
      void loadSources();
    }
  }, [visible, loadSources]);

  const filteredSources = useMemo(() => {
    if (filter === 'all') return sources;
    return sources.filter((item) => item.type === filter);
  }, [filter, sources]);

  const screenCount = useMemo(
    () => sources.filter((s) => s.type === 'screen').length,
    [sources]
  );
  const windowCount = useMemo(
    () => sources.filter((s) => s.type === 'window').length,
    [sources]
  );

  const handleConfirm = () => {
    const match = sources.find((item) => item.id === selectedId);
    if (match) {
      onSelectSource(match);
    }
  };

  const handleOpenSettings = () => {
    void window.desktopAPI?.openScreenPermissionsSettings();
  };

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleGroup}>
              <Text style={styles.title}>Select Capture Source</Text>
              <Text style={styles.subtitle}>
                Choose an entire display or an open application window to record
              </Text>
            </View>
            <View style={styles.headerActions}>
              <TouchableOpacity
                onPress={() => void loadSources()}
                style={styles.iconButton}
                accessibilityLabel="Refresh capture sources"
                activeOpacity={0.75}
              >
                <RefreshCw size={16} color="#CBD5E1" />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={onClose}
                style={styles.iconButton}
                accessibilityLabel="Close source picker"
                activeOpacity={0.75}
              >
                <X size={18} color="#CBD5E1" />
              </TouchableOpacity>
            </View>
          </View>

          {/* Segmented Filter Tabs */}
          <View style={styles.filterBar}>
            <View style={styles.segmentedTrack}>
              {(
                [
                  { key: 'all', label: `All (${sources.length})` },
                  { key: 'screen', label: `Displays (${screenCount})` },
                  { key: 'window', label: `Windows (${windowCount})` },
                ] as const
              ).map((tab) => {
                const active = filter === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    onPress={() => setFilter(tab.key)}
                    style={[styles.segmentButton, active && styles.segmentButtonActive]}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.segmentLabel,
                        active && styles.segmentLabelActive,
                      ]}
                    >
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* macOS Permission Notice */}
          {screenPermissionDenied && (
            <View style={styles.permissionBanner}>
              <ShieldAlert size={18} color="#F59E0B" />
              <View style={styles.permissionTextCol}>
                <Text style={styles.permissionTitle}>
                  Screen Recording permission required
                </Text>
                <Text style={styles.permissionBody}>
                  Allow StudioCast in System Settings &gt; Privacy &amp; Security &gt;
                  Screen Recording to view window thumbnails.
                </Text>
              </View>
              <TouchableOpacity
                onPress={handleOpenSettings}
                style={styles.settingsButton}
                activeOpacity={0.8}
              >
                <Text style={styles.settingsButtonText}>Open Settings</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Thumbnail Grid */}
          <ScrollView
            style={styles.gridScroll}
            contentContainerStyle={styles.gridContent}
          >
            {loading ? (
              <View style={styles.emptyState}>
                <ActivityIndicator size="large" color="#EF4444" />
                <Text style={styles.emptyText}>Scanning screens and windows…</Text>
              </View>
            ) : error ? (
              <View style={styles.emptyState}>
                <Text style={styles.errorText}>{error}</Text>
                <TouchableOpacity
                  onPress={() => void loadSources()}
                  style={styles.retryButton}
                  activeOpacity={0.8}
                >
                  <Text style={styles.retryButtonText}>Try Again</Text>
                </TouchableOpacity>
              </View>
            ) : filteredSources.length === 0 ? (
              <View style={styles.emptyState}>
                <Text style={styles.emptyText}>
                  No matching capture sources found. Try refreshing the list.
                </Text>
              </View>
            ) : (
              <View style={styles.grid}>
                {filteredSources.map((source) => {
                  const isSelected = source.id === selectedId;
                  return (
                    <TouchableOpacity
                      key={source.id}
                      onPress={() => setSelectedId(source.id)}
                      style={[
                        styles.sourceCard,
                        isSelected && styles.sourceCardSelected,
                      ]}
                      activeOpacity={0.85}
                    >
                      <View style={styles.thumbFrame}>
                        <Image
                          source={{ uri: source.thumbnail }}
                          style={styles.thumbImage}
                          resizeMode="contain"
                        />
                      </View>
                      <View style={styles.sourceMeta}>
                        {source.appIcon ? (
                          <Image
                            source={{ uri: source.appIcon }}
                            style={styles.appIcon}
                            resizeMode="contain"
                          />
                        ) : source.type === 'screen' ? (
                          <Monitor size={15} color="#94A3B8" />
                        ) : (
                          <AppWindow size={15} color="#94A3B8" />
                        )}
                        <Text style={styles.sourceName} numberOfLines={1}>
                          {source.name}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </ScrollView>

          {/* Footer */}
          <View style={styles.footer}>
            <TouchableOpacity
              onPress={onClose}
              style={styles.cancelButton}
              activeOpacity={0.8}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleConfirm}
              disabled={!selectedId}
              style={[
                styles.confirmButton,
                !selectedId && styles.confirmButtonDisabled,
              ]}
              activeOpacity={0.85}
            >
              <Text style={styles.confirmButtonText}>Use Selected Source</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.78)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  dialog: {
    width: '100%',
    maxWidth: 880,
    maxHeight: '86%',
    backgroundColor: '#1E293B',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#334155',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  headerTitleGroup: {
    flex: 1,
    gap: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '600',
    color: '#F8FAFC',
  },
  subtitle: {
    fontSize: 13,
    color: '#94A3B8',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  iconButton: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterBar: {
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(51, 65, 85, 0.6)',
  },
  segmentedTrack: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    backgroundColor: '#0F172A',
    padding: 4,
    borderRadius: 9,
    gap: 4,
  },
  segmentButton: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 6,
  },
  segmentButtonActive: {
    backgroundColor: '#334155',
  },
  segmentLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: '#94A3B8',
  },
  segmentLabelActive: {
    color: '#F8FAFC',
  },
  permissionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 24,
    marginTop: 16,
    padding: 14,
    backgroundColor: '#0F172A',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.4)',
  },
  permissionTextCol: {
    flex: 1,
    gap: 2,
  },
  permissionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FDE68A',
  },
  permissionBody: {
    fontSize: 12,
    color: '#CBD5E1',
  },
  settingsButton: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#334155',
  },
  settingsButtonText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#F8FAFC',
  },
  gridScroll: {
    flex: 1,
  },
  gridContent: {
    padding: 24,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 16,
  },
  sourceCard: {
    width: '31%',
    minWidth: 220,
    flexGrow: 1,
    maxWidth: 270,
    backgroundColor: '#0F172A',
    borderRadius: 10,
    borderWidth: 2,
    borderColor: '#334155',
    overflow: 'hidden',
  },
  sourceCardSelected: {
    borderColor: '#EF4444',
  },
  thumbFrame: {
    width: '100%',
    aspectRatio: 16 / 9,
    backgroundColor: '#020617',
    justifyContent: 'center',
    alignItems: 'center',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  sourceMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  appIcon: {
    width: 16,
    height: 16,
    borderRadius: 3,
  },
  sourceName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
    color: '#E2E8F0',
  },
  emptyState: {
    minHeight: 220,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  emptyText: {
    fontSize: 14,
    color: '#94A3B8',
    textAlign: 'center',
  },
  errorText: {
    fontSize: 14,
    color: '#FCA5A5',
    textAlign: 'center',
  },
  retryButton: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#334155',
  },
  retryButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#F8FAFC',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 24,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderBottomColor: '#334155',
    borderTopColor: '#334155',
    backgroundColor: '#0F172A',
  },
  cancelButton: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
  },
  cancelButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#CBD5E1',
  },
  confirmButton: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: '#EF4444',
  },
  confirmButtonDisabled: {
    opacity: 0.45,
  },
  confirmButtonText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
