import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  Dimensions,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import {
  AslabDatePickerModal,
  MONTH_NAMES_INDO,
  formatDateIndo,
  toLocalDateStr,
} from '@/components/aslab/aslab-date-picker-modal';
import { useAslab } from '@/features/aslab/aslab-context';
import { useNow } from '@/features/aslab/use-now';
import type { LabDoc, SprintSessionDoc } from '@/types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

const COLOR_MAROON = '#64102A';
const COLOR_MAROON_SOFT = '#FDF2F4';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_BORDER = '#E2E8F0';
const COLOR_CARD_BORDER = '#F1E9E9';
const COLOR_DIVIDER = '#EFE7E8';

const WEEK_HEADERS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
/** Kelompok untuk sesi dari kelas yang belum ditempatkan di laboratorium mana pun. */
const NO_ROOM = '__tanpa_lab__';

function getWeekDates(refDate: Date) {
  const dayOfWeek = refDate.getDay() === 0 ? 7 : refDate.getDay();
  const monday = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() - (dayOfWeek - 1));
  return WEEK_HEADERS.map((dayLabel, i) => {
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    return { dateStr: toLocalDateStr(d), dayLabel, dateNumber: d.getDate() };
  });
}

function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--.--';
  return `${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
}

function getStatus(sess: SprintSessionDoc) {
  if (sess.status === 'OPEN') return { label: 'Aktif', bg: '#DCFCE7', fg: '#15803D' };
  if (sess.status === 'CLOSED' || sess.closedAt) return { label: 'Selesai', bg: '#F1F5F9', fg: '#64748B' };
  return { label: 'Terjadwal', bg: '#FDE8EC', fg: COLOR_MAROON };
}

interface ScheduleItem {
  session: SprintSessionDoc;
  lab: LabDoc;
  roomKey: string;
  dateStr: string;
  start: number;
  end: number;
}

/**
 * Jadwal pemakaian laboratorium (baca saja): semua sesi dari kelas-kelas di setiap lab,
 * per tanggal. Sesi dikelola dari halaman Detail Kelas.
 */
export function AslabLabSchedule() {
  const { sessions, labs, rooms, users } = useAslab();
  const now = useNow();
  const todayStr = useMemo(() => toLocalDateStr(new Date(now)), [now]);

  const [weekRef, setWeekRef] = useState<Date>(() => new Date(now));
  const [selectedDate, setSelectedDate] = useState<string>(() => toLocalDateStr(new Date(now)));
  const [roomFilter, setRoomFilter] = useState<string>('all');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);

  const weekDays = useMemo(() => getWeekDates(weekRef), [weekRef]);
  const monthYearLabel = `${MONTH_NAMES_INDO[weekRef.getMonth()]} ${weekRef.getFullYear()}`;

  const activeRooms = useMemo(() => rooms.filter((r) => r.isActive), [rooms]);
  const roomNameById = useMemo(() => new Map(rooms.map((r) => [r.id, r.name])), [rooms]);
  const userNameById = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);

  // Sesi dari kelas aktif, lengkap dengan lab (ruangan) yang diwarisi dari kelasnya
  const items = useMemo<ScheduleItem[]>(() => {
    const labById = new Map(labs.map((lab) => [lab.id, lab]));
    const result: ScheduleItem[] = [];
    for (const session of sessions) {
      const lab = labById.get(session.labId);
      if (!lab || lab.isActive === false) continue;
      const start = new Date(session.startAt).getTime();
      const end = new Date(session.endAt).getTime();
      if (Number.isNaN(start)) continue;
      result.push({
        session,
        lab,
        roomKey: lab.roomId ?? NO_ROOM,
        dateStr: toLocalDateStr(new Date(start)),
        start,
        end: Number.isNaN(end) ? start : end,
      });
    }
    return result;
  }, [sessions, labs]);

  const datesWithSessions = useMemo(
    () => new Set(items.filter((it) => roomFilter === 'all' || it.roomKey === roomFilter).map((it) => it.dateStr)),
    [items, roomFilter]
  );

  // Sesi pada tanggal terpilih, dikelompokkan per laboratorium
  const groups = useMemo(() => {
    const dayItems = items
      .filter((it) => it.dateStr === selectedDate && (roomFilter === 'all' || it.roomKey === roomFilter))
      .sort((a, b) => a.start - b.start);
    const byRoom = new Map<string, ScheduleItem[]>();
    for (const it of dayItems) {
      const list = byRoom.get(it.roomKey) ?? [];
      list.push(it);
      byRoom.set(it.roomKey, list);
    }
    return Array.from(byRoom.entries())
      .map(([roomKey, list]) => ({
        roomKey,
        name: roomKey === NO_ROOM ? 'Belum ditempatkan di laboratorium' : roomNameById.get(roomKey) ?? 'Laboratorium',
        items: list,
        // Sesi yang jamnya bertabrakan dengan sesi lain di lab yang sama
        clashIds: roomKey === NO_ROOM ? new Set<string>() : findClashes(list),
      }))
      .sort((a, b) =>
        a.roomKey === NO_ROOM ? 1 : b.roomKey === NO_ROOM ? -1 : a.name.localeCompare(b.name)
      );
  }, [items, selectedDate, roomFilter, roomNameById]);

  const roomOptions = [
    { key: 'all', label: 'Semua Laboratorium' },
    ...activeRooms.map((room) => ({ key: room.id, label: room.name })),
    ...(items.some((it) => it.roomKey === NO_ROOM)
      ? [{ key: NO_ROOM, label: 'Belum ditempatkan di lab' }]
      : []),
  ];
  const roomFilterLabel = roomOptions.find((o) => o.key === roomFilter)?.label ?? 'Semua Laboratorium';

  const shiftWeek = (days: number) => {
    const next = new Date(weekRef);
    next.setDate(next.getDate() + days);
    setWeekRef(next);
  };

  const totalOnDay = groups.reduce((sum, g) => sum + g.items.length, 0);

  return (
    <View style={styles.container}>
      {/* ================= KALENDER MINGGU ================= */}
      <View style={styles.calendarCard}>
        <View style={styles.monthNavRow}>
          <View style={styles.monthNavCenterCluster}>
            <TouchableOpacity onPress={() => shiftWeek(-7)} style={styles.navArrowBtn} hitSlop={10}>
              <Ionicons name="chevron-back" size={20} color={COLOR_MAROON} />
            </TouchableOpacity>
            <Text style={styles.monthNavTitle}>{monthYearLabel}</Text>
            <TouchableOpacity onPress={() => shiftWeek(7)} style={styles.navArrowBtn} hitSlop={10}>
              <Ionicons name="chevron-forward" size={20} color={COLOR_MAROON} />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            onPress={() => setPickerOpen(true)}
            style={styles.datePickerTriggerBtn}
            hitSlop={10}
            accessibilityLabel="Pilih tanggal"
          >
            <Ionicons name="calendar-outline" size={20} color={COLOR_MAROON} />
          </TouchableOpacity>
        </View>

        <View style={styles.daysStripRow}>
          {weekDays.map((day) => {
            const isSelected = selectedDate === day.dateStr;
            const hasDot = datesWithSessions.has(day.dateStr);
            const isToday = day.dateStr === todayStr;
            return (
              <TouchableOpacity
                key={day.dateStr}
                style={[styles.dayPill, isSelected && styles.dayPillSelected, !isSelected && isToday && styles.dayPillToday]}
                onPress={() => setSelectedDate(day.dateStr)}
                activeOpacity={0.75}
              >
                <Text style={[styles.dayLabelText, isSelected && styles.dayTextSelected]}>{day.dayLabel}</Text>
                <Text style={[styles.dayNumberText, isSelected && styles.dayTextSelected]}>{day.dateNumber}</Text>
                <View
                  style={[
                    styles.indicatorDot,
                    isSelected ? styles.indicatorDotWhite : hasDot ? styles.indicatorDotActive : styles.indicatorDotHidden,
                  ]}
                />
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* ================= FILTER LAB ================= */}
      <View style={styles.filterRow}>
        <TouchableOpacity
          style={[styles.filterPill, roomFilter !== 'all' && styles.filterPillActive]}
          onPress={() => setFilterOpen(true)}
          activeOpacity={0.75}
        >
          <Ionicons
            name="business-outline"
            size={15}
            color={roomFilter !== 'all' ? COLOR_MAROON : COLOR_TEXT_DARK}
          />
          <Text
            style={[styles.filterPillText, roomFilter !== 'all' && styles.filterPillTextActive]}
            numberOfLines={1}
          >
            {roomFilterLabel}
          </Text>
          <Ionicons name="chevron-down" size={14} color={roomFilter !== 'all' ? COLOR_MAROON : COLOR_TEXT_MUTED} />
        </TouchableOpacity>
      </View>

      {/* ================= DAFTAR SESI PER LAB ================= */}
      <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
        <Text style={styles.dayTitle}>
          {formatDateIndo(selectedDate)} · {totalOnDay} sesi
        </Text>

        {groups.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="calendar-outline" size={44} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>Tidak ada sesi</Text>
            <Text style={styles.emptySub}>
              {roomFilter === 'all'
                ? `Belum ada sesi praktikum pada ${formatDateIndo(selectedDate)}.`
                : `${roomFilterLabel} tidak dipakai pada ${formatDateIndo(selectedDate)}.`}
            </Text>
          </View>
        ) : (
          groups.map((group) => (
            <View key={group.roomKey} style={styles.groupBlock}>
              <View style={styles.groupHeader}>
                <Ionicons
                  name={group.roomKey === NO_ROOM ? 'help-circle-outline' : 'business-outline'}
                  size={16}
                  color={COLOR_MAROON}
                />
                <Text style={styles.groupTitle} numberOfLines={1}>
                  {group.name}
                </Text>
                <Text style={styles.groupCount}>{group.items.length} sesi</Text>
              </View>

              <View style={styles.listCard}>
                {group.items.map((it, idx) => {
                  const status = getStatus(it.session);
                  const isClash = group.clashIds.has(it.session.id);
                  const asprakName = it.session.asprakId ? userNameById.get(it.session.asprakId) : undefined;
                  return (
                    <TouchableOpacity
                      key={it.session.id}
                      style={[styles.sessionRow, idx > 0 && styles.rowDivider]}
                      onPress={() =>
                        router.push(`/(aslab)/kelas/${encodeURIComponent(it.lab.id)}` as Href)
                      }
                      activeOpacity={0.7}
                    >
                      <View style={styles.timeCol}>
                        <Text style={styles.timeStart}>{formatClock(it.session.startAt)}</Text>
                        <Text style={styles.timeEnd}>{formatClock(it.session.endAt)}</Text>
                      </View>
                      <View style={styles.sessionText}>
                        <Text style={styles.sessionClass} numberOfLines={1}>
                          {it.lab.name}
                        </Text>
                        <Text style={styles.sessionSub} numberOfLines={1}>
                          Pertemuan {it.session.sessionNumber}
                          {asprakName ? ` · ${asprakName}` : ''}
                        </Text>
                      </View>
                      <View style={styles.badgeCol}>
                        <View style={[styles.badge, { backgroundColor: status.bg }]}>
                          <Text style={[styles.badgeText, { color: status.fg }]}>{status.label}</Text>
                        </View>
                        {isClash ? (
                          <View style={[styles.badge, styles.clashBadge]}>
                            <Text style={[styles.badgeText, styles.clashText]}>Bentrok</Text>
                          </View>
                        ) : null}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ))
        )}

        <Text style={styles.footNote}>
          Jadwal ini hanya untuk dilihat. Tambah, ubah, atau hapus sesi dari halaman Detail Kelas.
        </Text>
      </ScrollView>

      {/* ================= MODAL FILTER LAB ================= */}
      <Modal visible={filterOpen} transparent animationType="fade" onRequestClose={() => setFilterOpen(false)}>
        <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={() => setFilterOpen(false)}>
          <View style={styles.modalContentCard} onStartShouldSetResponder={() => true}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Filter Laboratorium</Text>
              <TouchableOpacity onPress={() => setFilterOpen(false)} hitSlop={8}>
                <Ionicons name="close" size={20} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.optionsScroll} contentContainerStyle={styles.optionsList}>
              {roomOptions.map((opt) => {
                const isActive = roomFilter === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.optionItem, isActive && styles.optionItemActive]}
                    onPress={() => {
                      setRoomFilter(opt.key);
                      setFilterOpen(false);
                    }}
                  >
                    <Text style={[styles.optionText, isActive && styles.optionTextActive]}>{opt.label}</Text>
                    {isActive ? <Ionicons name="checkmark" size={18} color={COLOR_MAROON} /> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </TouchableOpacity>
      </Modal>

      <AslabDatePickerModal
        visible={pickerOpen}
        value={selectedDate}
        markedDates={datesWithSessions}
        onSelect={(dateStr) => {
          setSelectedDate(dateStr);
          setWeekRef(new Date(`${dateStr}T00:00:00`));
        }}
        onClose={() => setPickerOpen(false)}
      />
    </View>
  );
}

/** ID sesi yang jamnya bertabrakan dengan sesi lain (daftar sudah urut berdasarkan jam mulai). */
function findClashes(list: ScheduleItem[]): Set<string> {
  const clashes = new Set<string>();
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      if (list[j].start >= list[i].end) break;
      clashes.add(list[i].session.id);
      clashes.add(list[j].session.id);
    }
  }
  return clashes;
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  calendarCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    marginHorizontal: s(16),
    marginTop: s(12),
    paddingVertical: s(14),
    paddingHorizontal: s(12),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  monthNavRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    paddingHorizontal: s(6),
    marginBottom: s(14),
  },
  monthNavCenterCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
  },
  navArrowBtn: {
    padding: s(4),
  },
  monthNavTitle: {
    fontSize: s(16),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  datePickerTriggerBtn: {
    position: 'absolute',
    right: s(4),
    padding: s(6),
  },
  daysStripRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dayPill: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: s(6),
    paddingHorizontal: s(6),
    borderRadius: s(12),
    minWidth: s(40),
    borderWidth: 1,
    borderColor: 'transparent',
  },
  dayPillSelected: {
    backgroundColor: COLOR_MAROON,
  },
  dayPillToday: {
    borderColor: '#F5D0D8',
  },
  dayLabelText: {
    fontSize: s(12),
    fontWeight: '500',
    color: COLOR_TEXT_MUTED,
    marginBottom: s(4),
  },
  dayNumberText: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  dayTextSelected: {
    color: '#FFFFFF',
  },
  indicatorDot: {
    width: s(4),
    height: s(4),
    borderRadius: s(2),
    marginTop: s(4),
  },
  indicatorDotWhite: {
    backgroundColor: '#FFFFFF',
  },
  indicatorDotActive: {
    backgroundColor: COLOR_MAROON,
  },
  indicatorDotHidden: {
    backgroundColor: 'transparent',
  },

  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: s(16),
    paddingTop: s(10),
  },
  filterPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    borderRadius: s(20),
    paddingVertical: s(9),
    paddingHorizontal: s(12),
    gap: s(6),
  },
  filterPillActive: {
    borderColor: COLOR_MAROON,
    backgroundColor: '#FFF5F6',
  },
  filterPillText: {
    flexShrink: 1,
    fontSize: s(12.5),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  filterPillTextActive: {
    color: COLOR_MAROON,
    fontWeight: '700',
  },

  listContent: {
    paddingHorizontal: s(16),
    paddingTop: s(12),
    paddingBottom: s(24),
    gap: s(12),
  },
  dayTitle: {
    fontSize: s(14),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  groupBlock: {
    gap: s(6),
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  groupTitle: {
    flex: 1,
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  groupCount: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
  },
  listCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    paddingHorizontal: s(14),
  },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingVertical: s(11),
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: COLOR_DIVIDER,
  },
  timeCol: {
    width: s(46),
    alignItems: 'center',
    paddingVertical: s(4),
    borderRadius: s(10),
    backgroundColor: COLOR_MAROON_SOFT,
  },
  timeStart: {
    fontSize: s(13),
    fontWeight: '800',
    color: COLOR_MAROON,
  },
  timeEnd: {
    fontSize: s(11),
    color: COLOR_TEXT_MUTED,
  },
  sessionText: {
    flex: 1,
  },
  sessionClass: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  sessionSub: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(1),
  },
  badgeCol: {
    alignItems: 'flex-end',
    gap: s(4),
  },
  badge: {
    paddingHorizontal: s(8),
    paddingVertical: s(3),
    borderRadius: s(10),
  },
  badgeText: {
    fontSize: s(10.5),
    fontWeight: '700',
  },
  clashBadge: {
    backgroundColor: '#FEE2E2',
  },
  clashText: {
    color: '#B91C1C',
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: s(32),
    paddingHorizontal: s(24),
    gap: s(6),
  },
  emptyTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  emptySub: {
    fontSize: s(12.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
  },
  footNote: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: s(24),
  },
  modalContentCard: {
    width: '100%',
    maxWidth: s(340),
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    padding: s(20),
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
  modalTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  optionsScroll: {
    maxHeight: s(360),
  },
  optionsList: {
    gap: s(6),
  },
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: s(12),
    paddingHorizontal: s(12),
    borderRadius: s(12),
    backgroundColor: '#F8FAFC',
  },
  optionItemActive: {
    backgroundColor: '#FFF5F6',
  },
  optionText: {
    fontSize: s(13),
    color: COLOR_TEXT_DARK,
    fontWeight: '500',
  },
  optionTextActive: {
    color: COLOR_MAROON,
    fontWeight: '700',
  },
});
