import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Dimensions, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

export const MONTH_NAMES_INDO = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];
const DAY_NAMES_INDO = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const WEEK_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

/** YYYY-MM-DD berdasarkan zona waktu lokal (bukan UTC). */
export function toLocalDateStr(d: Date): string {
  const pad = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "2026-12-08" -> "Sel, 8 Des 2026" (sama dengan format halaman Jadwal). */
export function formatDateIndo(dateStr?: string): string {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return `${DAY_NAMES_INDO[d.getDay()]}, ${d.getDate()} ${MONTH_NAMES_INDO[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`;
}

function getMonthCalendarDays(year: number, month: number) {
  let startDayOfWeek = new Date(year, month, 1).getDay() - 1;
  if (startDayOfWeek === -1) startDayOfWeek = 6;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const days: { day: number; dateStr: string; isCurrentMonth: boolean }[] = [];

  for (let i = startDayOfWeek; i > 0; i--) {
    const d = new Date(year, month, 1 - i);
    days.push({ day: d.getDate(), dateStr: toLocalDateStr(d), isCurrentMonth: false });
  }
  for (let i = 1; i <= daysInMonth; i++) {
    days.push({ day: i, dateStr: toLocalDateStr(new Date(year, month, i)), isCurrentMonth: true });
  }
  const remaining = (7 - (days.length % 7)) % 7;
  for (let i = 1; i <= remaining; i++) {
    const d = new Date(year, month + 1, i);
    days.push({ day: i, dateStr: toLocalDateStr(d), isCurrentMonth: false });
  }
  return days;
}

interface AslabDatePickerModalProps {
  visible: boolean;
  /** Tanggal terpilih, format YYYY-MM-DD */
  value: string;
  /** Opsional: tanggal yang diberi titik penanda (mis. tanggal yang memiliki sesi). */
  markedDates?: Set<string>;
  onSelect: (dateStr: string) => void;
  onClose: () => void;
}

/**
 * Kalender "Pilih Tanggal" — tampilan identik dengan filter tanggal di halaman Jadwal
 * role Asisten Praktikum (navigasi bulan, grid Sen–Min, tombol Hari Ini & Tutup).
 */
export function AslabDatePickerModal({
  visible,
  value,
  markedDates,
  onSelect,
  onClose,
}: AslabDatePickerModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {visible ? (
        <DatePickerContent
          value={value}
          markedDates={markedDates}
          onSelect={onSelect}
          onClose={onClose}
        />
      ) : null}
    </Modal>
  );
}

function DatePickerContent({
  value,
  markedDates,
  onSelect,
  onClose,
}: Omit<AslabDatePickerModalProps, 'visible'>) {
  // Bulan yang ditampilkan dimulai dari bulan tanggal terpilih
  const [monthRef, setMonthRef] = useState<Date>(() => {
    const d = value ? new Date(`${value}T00:00:00`) : new Date();
    return Number.isNaN(d.getTime()) ? new Date() : new Date(d.getFullYear(), d.getMonth(), 1);
  });

  const pick = (dateStr: string) => {
    onSelect(dateStr);
    onClose();
  };

  return (
    <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={onClose}>
      <View style={styles.datePickerModalCard} onStartShouldSetResponder={() => true}>
        <View style={styles.modalHeaderRow}>
          <View style={styles.modalTitleWrap}>
            <Ionicons name="calendar-outline" size={20} color={COLOR_MAROON} />
            <Text style={styles.modalTitle}>Pilih Tanggal</Text>
          </View>
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={22} color={COLOR_TEXT_MUTED} />
          </TouchableOpacity>
        </View>

        <View style={styles.modalMonthNavRow}>
          <TouchableOpacity
            onPress={() => setMonthRef(new Date(monthRef.getFullYear(), monthRef.getMonth() - 1, 1))}
            style={styles.modalNavBtn}
            activeOpacity={0.7}
          >
            <Ionicons name="chevron-back" size={18} color={COLOR_MAROON} />
          </TouchableOpacity>
          <Text style={styles.modalMonthNavTitle}>
            {`${MONTH_NAMES_INDO[monthRef.getMonth()]} ${monthRef.getFullYear()}`}
          </Text>
          <TouchableOpacity
            onPress={() => setMonthRef(new Date(monthRef.getFullYear(), monthRef.getMonth() + 1, 1))}
            style={styles.modalNavBtn}
            activeOpacity={0.7}
          >
            <Ionicons name="chevron-forward" size={18} color={COLOR_MAROON} />
          </TouchableOpacity>
        </View>

        <View style={styles.modalWeekHeaderRow}>
          {WEEK_HEADERS.map((day) => (
            <Text key={day} style={styles.modalWeekHeaderDay}>
              {day}
            </Text>
          ))}
        </View>

        <View style={styles.modalDaysGrid}>
          {getMonthCalendarDays(monthRef.getFullYear(), monthRef.getMonth()).map((cell) => {
            const isSelected = value === cell.dateStr;
            return (
              <TouchableOpacity
                key={`m-day-${cell.dateStr}`}
                style={[
                  styles.modalDayCell,
                  isSelected && styles.modalDayCellSelected,
                  !cell.isCurrentMonth && styles.modalDayCellOutside,
                ]}
                onPress={() => pick(cell.dateStr)}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.modalDayCellText,
                    isSelected && styles.modalDayCellTextSelected,
                    !cell.isCurrentMonth && styles.modalDayCellTextOutside,
                  ]}
                >
                  {cell.day}
                </Text>
                {markedDates?.has(cell.dateStr) ? (
                  <View style={[styles.modalCellDot, isSelected && styles.modalCellDotSelected]} />
                ) : null}
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.modalFooterRow}>
          <TouchableOpacity
            style={styles.modalTodayBtn}
            onPress={() => pick(toLocalDateStr(new Date()))}
            activeOpacity={0.7}
          >
            <Text style={styles.modalTodayBtnText}>Hari Ini</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.modalCloseBtn} onPress={onClose} activeOpacity={0.7}>
            <Text style={styles.modalCloseBtnText}>Tutup</Text>
          </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: s(24),
  },
  datePickerModalCard: {
    width: '100%',
    maxWidth: s(350),
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    padding: s(18),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 10,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: s(14),
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: s(10),
  },
  modalTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  modalTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  // Style di bawah mengikuti kalender filter Jadwal role Asisten Praktikum ((main)/explore.tsx)
  modalMonthNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: s(8),
    marginBottom: s(12),
  },
  modalNavBtn: {
    padding: s(6),
  },
  modalMonthNavTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  modalWeekHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: s(8),
  },
  modalWeekHeaderDay: {
    width: `${100 / 7}%`,
    textAlign: 'center',
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
  },
  modalDaysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: s(14),
  },
  modalDayCell: {
    width: `${100 / 7}%`,
    height: s(38),
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: s(10),
    marginVertical: s(2),
  },
  modalDayCellSelected: {
    backgroundColor: COLOR_MAROON,
  },
  modalDayCellOutside: {
    opacity: 0.35,
  },
  modalDayCellText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  modalDayCellTextSelected: {
    color: '#FFFFFF',
  },
  modalDayCellTextOutside: {
    color: COLOR_TEXT_MUTED,
  },
  modalCellDot: {
    width: s(4),
    height: s(4),
    borderRadius: s(2),
    backgroundColor: COLOR_MAROON,
    marginTop: s(2),
  },
  modalCellDotSelected: {
    backgroundColor: '#FFFFFF',
  },
  modalFooterRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: s(10),
    paddingTop: s(10),
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  modalTodayBtn: {
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    borderRadius: s(12),
    backgroundColor: '#FDE8EC',
  },
  modalTodayBtnText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_MAROON,
  },
  modalCloseBtn: {
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    borderRadius: s(12),
    backgroundColor: '#F1F5F9',
  },
  modalCloseBtnText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
  },
});
