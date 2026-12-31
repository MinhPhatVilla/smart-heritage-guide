import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  X,
} from 'lucide-react-native';
import { ExperienceTag } from '../types/heritage';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS } from '../theme';

// ---------------------------------------------------------------------------
// 1. Zone <-> Experience Tag Compatibility Rules (Geographic Sanity)
// ---------------------------------------------------------------------------
export const ALLOWED_TAGS_BY_ZONE: Record<string, ExperienceTag[]> = {
  hcm: [
    'history',
    'architecture',
    'museum',
    'spiritual',
    'beach_island',
    'nature_eco',
    'photo_checkin',
    'local_life',
    'nightlife',
  ],
  'hcm.core': [
    'history',
    'architecture',
    'museum',
    'spiritual',
    'photo_checkin',
    'local_life',
    'nightlife',
  ],
  'hcm.suburban': [
    'history',
    'nature_eco',
    'beach_island',
    'spiritual',
    'photo_checkin',
    'local_life',
  ],
  'hcm.binh_duong': [
    'history',
    'architecture',
    'spiritual',
    'nature_eco',
    'photo_checkin',
    'local_life',
  ],
  'hcm.vung_tau': [
    'beach_island',
    'history',
    'architecture',
    'museum',
    'spiritual',
    'nature_eco',
    'photo_checkin',
    'local_life',
    'nightlife',
  ],
  'hcm.con_dao': [
    'beach_island',
    'history',
    'museum',
    'spiritual',
    'nature_eco',
    'photo_checkin',
  ],
};

export function getAllowedTagsForZone(zonePath: string): ExperienceTag[] {
  return ALLOWED_TAGS_BY_ZONE[zonePath] || ALLOWED_TAGS_BY_ZONE.hcm;
}

export function getZoneTagHint(zonePath: string): string | null {
  switch (zonePath) {
    case 'hcm.core':
      return 'Nội thành TP.HCM tập trung di sản, bảo tàng, kiến trúc, ẩm thực & đêm (không gồm Biển đảo / Sinh thái rừng).';
    case 'hcm.binh_duong':
      return 'Bình Dương phù hợp di tích, nhà cổ, chùa cổ, làng nghề & sinh thái (không có Biển đảo).';
    case 'hcm.suburban':
      return 'Củ Chi – Cần Giờ nổi bật lịch sử địa đạo, rừng ngập mặn sinh thái & ven biển Cần Giờ.';
    case 'hcm.vung_tau':
      return 'Vũng Tàu kết hợp biển đảo, hải đăng, kiến trúc cổ, tâm linh & ẩm thực biển.';
    case 'hcm.con_dao':
      return 'Côn Đảo chuyên di tích lịch sử, tâm linh, biển đảo & vườn quốc gia sinh thái.';
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// 2. Date Helpers (Local YYYY-MM-DD, Day Labels, Range Checks)
// ---------------------------------------------------------------------------
const WEEKDAY_SHORT_VI = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const MONTH_NAMES_VI = [
  'Tháng 1',
  'Tháng 2',
  'Tháng 3',
  'Tháng 4',
  'Tháng 5',
  'Tháng 6',
  'Tháng 7',
  'Tháng 8',
  'Tháng 9',
  'Tháng 10',
  'Tháng 11',
  'Tháng 12',
];

export function toLocalDateIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseLocalDateIso(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  return new Date(y, m - 1, d);
}

export function addDaysIso(iso: string, offsetDays: number): string {
  const dt = parseLocalDateIso(iso);
  dt.setDate(dt.getDate() + offsetDays);
  return toLocalDateIso(dt);
}

export function formatTripDateLabel(iso: string, includeYear = false): string {
  const dt = parseLocalDateIso(iso);
  const wd = WEEKDAY_SHORT_VI[dt.getDay()];
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  return includeYear ? `${wd}, ${dd}/${mm}/${dt.getFullYear()}` : `${wd}, ${dd}/${mm}`;
}

export function parseHhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  const safeH = Number.isFinite(h) ? Math.max(0, Math.min(23, h)) : 8;
  const safeM = Number.isFinite(m) ? Math.max(0, Math.min(59, m)) : 0;
  return safeH * 60 + safeM;
}

export function formatMinutesToHhmm(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 45, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatVndInputDisplay(rawDigits: string): string {
  const digits = rawDigits.replace(/\D/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('vi-VN');
}

// ---------------------------------------------------------------------------
// 3. Interactive Month Calendar Modal (Pick any date in any month)
// ---------------------------------------------------------------------------
export interface MonthCalendarModalProps {
  visible: boolean;
  selectedDateIso: string;
  numDays: number;
  onSelectDate: (iso: string) => void;
  onClose: () => void;
}

export const MonthCalendarModal: React.FC<MonthCalendarModalProps> = ({
  visible,
  selectedDateIso,
  numDays,
  onSelectDate,
  onClose,
}) => {
  const todayIso = useMemo(() => toLocalDateIso(new Date()), []);
  const initialDate = useMemo(
    () => parseLocalDateIso(selectedDateIso),
    [selectedDateIso]
  );
  const [viewYear, setViewYear] = useState<number>(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(initialDate.getMonth());

  useEffect(() => {
    if (visible) {
      const dt = parseLocalDateIso(selectedDateIso);
      setViewYear(dt.getFullYear());
      setViewMonth(dt.getMonth());
    }
  }, [visible, selectedDateIso]);

  const endDateIso = useMemo(
    () => addDaysIso(selectedDateIso, Math.max(0, numDays - 1)),
    [selectedDateIso, numDays]
  );

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // Monday-first grid (T2=0 .. CN=6)
    const startOffset = (firstOfMonth.getDay() + 6) % 7;
    const cells: Array<{ iso: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ iso: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = toLocalDateIso(new Date(viewYear, viewMonth, d));
      cells.push({ iso, dayNum: d });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ iso: null, dayNum: null });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.dialogCard}>
          <View style={styles.dialogHeader}>
            <View style={styles.dialogTitleRow}>
              <Calendar size={16} color={COLORS.accent} />
              <Text style={styles.dialogTitle}>Chọn ngày khởi hành</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeIconBtn}>
              <X size={16} color={COLORS.inkSecondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.monthNavRow}>
            <TouchableOpacity
              onPress={handlePrevMonth}
              style={styles.monthNavBtn}
              accessibilityLabel="Tháng trước"
            >
              <ChevronLeft size={16} color={COLORS.ink} />
            </TouchableOpacity>
            <Text style={styles.monthTitle}>
              {MONTH_NAMES_VI[viewMonth]} {viewYear}
            </Text>
            <TouchableOpacity
              onPress={handleNextMonth}
              style={styles.monthNavBtn}
              accessibilityLabel="Tháng sau"
            >
              <ChevronRight size={16} color={COLORS.ink} />
            </TouchableOpacity>
          </View>

          <View style={styles.weekdayRow}>
            {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((w) => (
              <Text key={w} style={styles.weekdayLabel}>
                {w}
              </Text>
            ))}
          </View>

          <View style={styles.daysGrid}>
            {calendarCells.map((cell, idx) => {
              if (!cell.iso || cell.dayNum === null) {
                return <View key={`e-${idx}`} style={styles.dayCell} />;
              }
              const isPast = cell.iso < todayIso;
              const isStart = cell.iso === selectedDateIso;
              const isInRange =
                cell.iso >= selectedDateIso && cell.iso <= endDateIso;
              const isToday = cell.iso === todayIso;

              return (
                <TouchableOpacity
                  key={cell.iso}
                  disabled={isPast}
                  activeOpacity={0.8}
                  onPress={() => {
                    onSelectDate(cell.iso!);
                    onClose();
                  }}
                  style={[
                    styles.dayCell,
                    isInRange && !isStart && styles.dayCellInRange,
                    isStart && styles.dayCellSelected,
                    isToday && !isStart && styles.dayCellToday,
                    isPast && styles.dayCellDisabled,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayCellText,
                      isInRange && !isStart && styles.dayCellTextInRange,
                      isStart && styles.dayCellTextSelected,
                      isPast && styles.dayCellTextDisabled,
                    ]}
                  >
                    {cell.dayNum}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.calendarFooter}>
            <Text style={styles.calendarRangeSummary}>
              {numDays === 1
                ? `Ngày đi: ${formatTripDateLabel(selectedDateIso, true)}`
                : `${formatTripDateLabel(selectedDateIso)} → ${formatTripDateLabel(endDateIso)} (${numDays} ngày)`}
            </Text>
            <TouchableOpacity
              onPress={() => {
                onSelectDate(todayIso);
                onClose();
              }}
              style={styles.todayQuickBtn}
            >
              <Text style={styles.todayQuickText}>Hôm nay</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

// ---------------------------------------------------------------------------
// 4. Interactive Wheel / Drum Time Picker Modal (Hour + Minute Reels)
// ---------------------------------------------------------------------------
const WHEEL_ITEM_HEIGHT = 42;
const WHEEL_VISIBLE_ROWS = 5;
const WHEEL_HOURS = Array.from({ length: 19 }, (_, i) => i + 5); // 05:00 .. 23:00
const QUARTER_HOURS = [0, 15, 30, 45];
const EVERY_MINUTE = Array.from({ length: 60 }, (_, i) => i);

export interface WheelTimePickerModalProps {
  arrivalTime?: string;
  visible: boolean;
  title: string;
  valueHhmm: string;
  onConfirm: (hhmm: string) => void;
  onClose: () => void;
}

export const WheelTimePickerModal: React.FC<WheelTimePickerModalProps> = ({
  arrivalTime,
  visible,
  title,
  valueHhmm,
  onConfirm,
  onClose,
}) => {
  const initialMins = parseHhmmToMinutes(valueHhmm);
  const minutes = arrivalTime ? EVERY_MINUTE : QUARTER_HOURS;
  const initialHour = Math.max(5, Math.min(23, Math.floor(initialMins / 60)));
  const initialMinSnap = minutes.reduce((best, cand) =>
    Math.abs(cand - (initialMins % 60)) < Math.abs(best - (initialMins % 60))
      ? cand
      : best
  );

  const [pickedHour, setPickedHour] = useState<number>(initialHour);
  const [pickedMinute, setPickedMinute] = useState<number>(initialMinSnap);

  const hourScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const minScrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  useEffect(() => {
    if (!visible) return;
    const mins = parseHhmmToMinutes(valueHhmm);
    const h = Math.max(5, Math.min(23, Math.floor(mins / 60)));
    const m = minutes.reduce((best, cand) =>
      Math.abs(cand - (mins % 60)) < Math.abs(best - (mins % 60)) ? cand : best
    );
    setPickedHour(h);
    setPickedMinute(m);
    const hIdx = WHEEL_HOURS.indexOf(h);
    const mIdx = minutes.indexOf(m);
    const timer = setTimeout(() => {
      hourScrollRef.current?.scrollTo({
        y: Math.max(0, hIdx) * WHEEL_ITEM_HEIGHT,
        animated: false,
      });
      minScrollRef.current?.scrollTo({
        y: Math.max(0, mIdx) * WHEEL_ITEM_HEIGHT,
        animated: false,
      });
    }, 30);
    return () => clearTimeout(timer);
  }, [visible, valueHhmm, minutes]);

  const handleHourScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(e.nativeEvent.contentOffset.y / WHEEL_ITEM_HEIGHT);
    const clamped = Math.max(0, Math.min(WHEEL_HOURS.length - 1, idx));
    setPickedHour(WHEEL_HOURS[clamped]);
  };

  const handleMinScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const idx = Math.round(e.nativeEvent.contentOffset.y / WHEEL_ITEM_HEIGHT);
    const clamped = Math.max(0, Math.min(minutes.length - 1, idx));
    setPickedMinute(minutes[clamped]);
  };

  const selectHour = (h: number, idx: number) => {
    setPickedHour(h);
    hourScrollRef.current?.scrollTo({
      y: idx * WHEEL_ITEM_HEIGHT,
      animated: true,
    });
  };

  const selectMinute = (m: number, idx: number) => {
    setPickedMinute(m);
    minScrollRef.current?.scrollTo({
      y: idx * WHEEL_ITEM_HEIGHT,
      animated: true,
    });
  };

  const stepByQuarter = (deltaQuarters: number) => {
    const current = pickedHour * 60 + pickedMinute;
    const next = Math.max(5 * 60, Math.min(23 * 60 + (arrivalTime ? 59 : 45), current + deltaQuarters * 15));
    const nextH = Math.floor(next / 60);
    const nextM = next % 60;
    const hIdx = WHEEL_HOURS.indexOf(nextH);
    const mIdx = minutes.indexOf(nextM);
    if (hIdx >= 0) selectHour(nextH, hIdx);
    if (mIdx >= 0) selectMinute(nextM, mIdx);
  };

  const formatted = `${String(pickedHour).padStart(2, '0')}:${String(pickedMinute).padStart(2, '0')}`;
  const drift = pickedHour * 60 + pickedMinute - initialMins;
  const invalid = !!arrivalTime && formatted <= arrivalTime;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.dialogCard}>
          <View style={styles.dialogHeader}>
            <View style={styles.dialogTitleRow}>
              <Clock size={16} color={COLORS.accent} />
              <Text style={styles.dialogTitle}>{title}</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeIconBtn}>
              <X size={16} color={COLORS.inkSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.wheelHint}>
            {arrivalTime
              ? invalid ? `Giờ rời điểm phải sau ${arrivalTime}`
                : `Đến lúc ${arrivalTime} · ${drift === 0 ? 'Đúng giờ' : (drift < 0 ? 'Sớm ' : 'Trễ ') + Math.abs(drift) + ' phút'} · Giữ cả các điểm trước đó`
              : 'Cuộn hoặc chạm vào cột Giờ / Phút để chọn thời gian'}
          </Text>

          <View style={styles.wheelStage}>
            <View style={styles.wheelCenterHighlight} pointerEvents="none" />

            {/* Hour Drum */}
            <View style={styles.wheelCol}>
              <Text style={styles.wheelColLabel}>Giờ</Text>
              <ScrollView
                ref={hourScrollRef}
                showsVerticalScrollIndicator={false}
                snapToInterval={WHEEL_ITEM_HEIGHT}
                decelerationRate="fast"
                onMomentumScrollEnd={handleHourScrollEnd}
                onScrollEndDrag={handleHourScrollEnd}
                style={styles.wheelScroll}
                contentContainerStyle={{
                  paddingVertical: WHEEL_ITEM_HEIGHT * 2,
                }}
              >
                {WHEEL_HOURS.map((h, idx) => {
                  const active = h === pickedHour;
                  return (
                    <TouchableOpacity
                      key={h}
                      activeOpacity={0.75}
                      onPress={() => selectHour(h, idx)}
                      style={styles.wheelItem}
                    >
                      <Text
                        style={[
                          styles.wheelItemText,
                          active && styles.wheelItemTextActive,
                        ]}
                      >
                        {String(h).padStart(2, '0')}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            <Text style={styles.wheelColon}>:</Text>

            {/* Minute Drum */}
            <View style={styles.wheelCol}>
              <Text style={styles.wheelColLabel}>Phút</Text>
              <ScrollView
                ref={minScrollRef}
                showsVerticalScrollIndicator={false}
                snapToInterval={WHEEL_ITEM_HEIGHT}
                decelerationRate="fast"
                onMomentumScrollEnd={handleMinScrollEnd}
                onScrollEndDrag={handleMinScrollEnd}
                style={styles.wheelScroll}
                contentContainerStyle={{
                  paddingVertical: WHEEL_ITEM_HEIGHT * 2,
                }}
              >
                {minutes.map((m, idx) => {
                  const active = m === pickedMinute;
                  return (
                    <TouchableOpacity
                      key={m}
                      activeOpacity={0.75}
                      onPress={() => selectMinute(m, idx)}
                      style={styles.wheelItem}
                    >
                      <Text
                        style={[
                          styles.wheelItemText,
                          active && styles.wheelItemTextActive,
                        ]}
                      >
                        {String(m).padStart(2, '0')}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </View>

          <View style={styles.stepperRow}>
            <TouchableOpacity
              onPress={() => stepByQuarter(-1)}
              style={styles.stepperBtn}
            >
              <Text style={styles.stepperBtnText}>− 15 phút</Text>
            </TouchableOpacity>
            <Text style={styles.wheelPreviewBadge}>{formatted}</Text>
            <TouchableOpacity
              onPress={() => stepByQuarter(1)}
              style={styles.stepperBtn}
            >
              <Text style={styles.stepperBtnText}>+ 15 phút</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            activeOpacity={0.86}
            onPress={() => {
              onConfirm(formatted);
              onClose();
            }}
            disabled={invalid}
            style={[styles.confirmBtn, invalid && { opacity: 0.5 }]}
          >
            <Text style={styles.confirmBtnText}>{arrivalTime ? 'Tính lại lịch từ' : 'Xác nhận khung giờ'} {formatted}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 20, 0.48)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 16,
    gap: 12,
    ...SHADOWS.floating,
  },
  dialogHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dialogTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  dialogTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  closeIconBtn: {
    width: 30,
    height: 30,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthNavBtn: {
    width: 34,
    height: 34,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.ink,
  },
  weekdayRow: {
    flexDirection: 'row',
  },
  weekdayLabel: {
    flex: 1,
    textAlign: 'center',
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkMuted,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.2857%',
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: RADII.md,
    marginVertical: 1,
  },
  dayCellSelected: {
    backgroundColor: COLORS.accent,
  },
  dayCellInRange: {
    backgroundColor: COLORS.accentSoft,
  },
  dayCellToday: {
    borderWidth: 1.5,
    borderColor: COLORS.accent,
  },
  dayCellDisabled: {
    opacity: 0.35,
  },
  dayCellText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  dayCellTextInRange: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  dayCellTextSelected: {
    color: COLORS.white,
    fontWeight: '800',
  },
  dayCellTextDisabled: {
    color: COLORS.inkMuted,
  },
  calendarFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  calendarRangeSummary: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  todayQuickBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  todayQuickText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  wheelHint: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    color: COLORS.inkMuted,
    textAlign: 'center',
  },
  wheelStage: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    position: 'relative',
    paddingVertical: 4,
  },
  wheelCenterHighlight: {
    position: 'absolute',
    left: 16,
    right: 16,
    top: 22 + WHEEL_ITEM_HEIGHT * 2,
    height: WHEEL_ITEM_HEIGHT,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
  },
  wheelCol: {
    width: 96,
    alignItems: 'center',
  },
  wheelColLabel: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.inkMuted,
    marginBottom: 4,
  },
  wheelScroll: {
    height: WHEEL_ITEM_HEIGHT * WHEEL_VISIBLE_ROWS,
    width: '100%',
  },
  wheelItem: {
    height: WHEEL_ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelItemText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  wheelItemTextActive: {
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.accentDeep,
  },
  wheelColon: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 22,
    fontWeight: '800',
    color: COLORS.ink,
    marginTop: 18,
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  stepperBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  stepperBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  wheelPreviewBadge: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.accentDeep,
  },
  confirmBtn: {
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.white,
  },
});
