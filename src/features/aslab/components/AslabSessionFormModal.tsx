import { Feather } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import {
  AslabDatePickerModal,
  formatDateIndo,
} from '@/components/aslab/aslab-date-picker-modal';
import { AslabTimePickerModal } from '@/components/aslab/aslab-time-picker-modal';
import { LaboraColors } from '@/constants/theme';
import { getDashboardDateRangeBounds } from '@/features/aslab/aslab-dashboard-helpers';

/** Lab (ruangan) yang sudah terdaftar: nama lab, gedungnya, dan titik geofence. */
export interface RoomOption {
  /** ID ruangan (koleksi rooms) */
  key: string;
  /** Nama lab, mis. "Lab A" */
  name: string;
  /** Gedung tempat lab berada, mis. "Gedung A" */
  building: string;
  /** Lantai / ruang (opsional) */
  address?: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
}

/** Kelas yang sudah ada pada praktikum ini (dokumen labs). */
export interface ClassOption {
  labId: string;
  label: string;
  room: RoomOption | null;
}

/** Hasil form "Tambah Kelas": hanya data kelas (jadwal dibuat lewat Tambah Sesi). */
export interface ClassFormValues {
  className: string;
  /** Laboratorium tempat kelas dilaksanakan; gedung mengikuti laboratorium ini. */
  room: RoomOption;
}

/** Hasil form "Tambah Sesi": satu pertemuan untuk kelas yang dikunci. */
export interface SessionFormValues {
  sessionNumber: number;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
}

interface AslabSessionFormModalProps {
  visible: boolean;
  totalMeetings?: number;
  /** Kelas yang sudah ada, untuk mencegah nama kelas ganda. */
  classes: ClassOption[];
  /** Daftar lab terdaftar untuk rekomendasi kolom Lab. */
  rooms: RoomOption[];
  /** Pertemuan yang sudah dijadwalkan, untuk menentukan nomor pertemuan berikutnya. */
  takenSessions: { labId: string; sessionNumber: number }[];
  /**
   * Bila diisi, form berada dalam mode "Tambah Sesi" (dari Detail Kelas):
   * hanya tanggal & jam yang diisi. Bila kosong, form berada dalam mode "Tambah Kelas".
   */
  lockedClass?: ClassOption;
  editingSession?: SessionFormValues;
  /**
   * Bila diisi (tanpa lockedClass), form berada dalam mode "Edit Kelas":
   * nama kelas & lab terisi dari kelas ini.
   */
  editingClass?: ClassOption;
  /**
   * Alasan lab tidak boleh diganti (mode Edit Kelas), mis. kelas sudah punya sesi
   * yang dibuka/ditutup. Bila diisi, kolom Lab dikunci ke lab saat ini.
   */
  roomLockedReason?: string;
  onSubmitClass?: (values: ClassFormValues) => Promise<void>;
  onSubmitSession?: (values: SessionFormValues) => Promise<void>;
  onClose: () => void;
}

export function AslabSessionFormModal(props: AslabSessionFormModalProps) {
  const { visible, onClose } = props;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <SessionFormContent key={visible ? props.editingSession?.sessionNumber ?? 'new' : 'closed'} {...props} />
      </View>
    </Modal>
  );
}

function isValidTime(value: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return false;
  return Number(match[1]) <= 23 && Number(match[2]) <= 59;
}

function isValidDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const d = new Date(year, month - 1, day);
  // Tolak tanggal yang "meluap", mis. 2026-02-31
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day;
}

function SessionFormContent({
  totalMeetings,
  classes,
  rooms,
  takenSessions,
  lockedClass,
  editingSession,
  editingClass,
  roomLockedReason,
  onSubmitClass,
  onSubmitSession,
  onClose,
}: AslabSessionFormModalProps) {
  const isSessionMode = Boolean(lockedClass);
  const isEditMode = !isSessionMode && Boolean(editingClass);
  const roomLocked = isEditMode && Boolean(roomLockedReason);
  const maxMeetings = totalMeetings && totalMeetings > 0 ? totalMeetings : 50;

  // Mode Tambah / Edit Kelas
  const [className, setClassName] = useState(() => (isEditMode ? editingClass?.label ?? '' : ''));
  const [labQuery, setLabQuery] = useState(() =>
    isEditMode ? editingClass?.room?.name ?? '' : ''
  );
  // ID ruangan terpilih: nama lab boleh sama di gedung berbeda (unik = nama + gedung)
  const [selectedRoomKey, setSelectedRoomKey] = useState(() =>
    isEditMode ? editingClass?.room?.key ?? '' : ''
  );
  const [labFocused, setLabFocused] = useState(false);

  // Mode Tambah Sesi
  const [date, setDate] = useState(() =>
    editingSession?.date ?? getDashboardDateRangeBounds('today').startIsoWib.slice(0, 10));
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [timePickerTarget, setTimePickerTarget] = useState<'start' | 'end' | null>(null);
  const [startTime, setStartTime] = useState(editingSession?.startTime ?? '');
  const [endTime, setEndTime] = useState(editingSession?.endTime ?? '');

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const existingClass = classes.find(
    (c) =>
      c.labId !== editingClass?.labId &&
      c.label.trim().toLowerCase() === className.trim().toLowerCase()
  );

  const normalizedLab = labQuery.trim().toLowerCase();
  // Lab dianggap "ditemukan" bila namanya sama persis (tanpa beda huruf besar/kecil)
  const exactRooms = rooms.filter(room => room.name.trim().toLowerCase() === normalizedLab);
  const matchedRoom = exactRooms.find(room => room.key === selectedRoomKey) ??
    (exactRooms.length === 1 ? exactRooms[0] : null);
  const labSuggestions =
    normalizedLab && !matchedRoom
      ? rooms
          .map((room) => {
            const name = room.name.toLowerCase();
            let score = -1;
            if (name.startsWith(normalizedLab)) score = 0;
            else if (name.split(/\s+/).some((w) => w.startsWith(normalizedLab))) score = 1;
            else if (name.includes(normalizedLab)) score = 2;
            return { room, score };
          })
          .filter((item) => item.score >= 0)
          .sort((a, b) => a.score - b.score || a.room.name.localeCompare(b.room.name))
          .slice(0, 6)
          .map((item) => item.room)
      : [];
  const labNotFound = Boolean(normalizedLab) && !matchedRoom && labSuggestions.length === 0;

  /** Nomor pertemuan berikutnya yang belum terjadwal untuk kelas ini (null bila sudah penuh). */
  const nextNumberFor = (labId: string): number | null => {
    const used = new Set(
      takenSessions.filter((t) => t.labId === labId).map((t) => t.sessionNumber)
    );
    for (let n = 1; n <= maxMeetings; n += 1) if (!used.has(n)) return n;
    return null;
  };
  const nextSessionNumber = editingSession?.sessionNumber ?? (lockedClass ? nextNumberFor(lockedClass.labId) : null);

  const handleSelectRoom = (room: RoomOption) => {
    setLabQuery(room.name);
    setSelectedRoomKey(room.key);
    setError(null);
  };

  const submit = async (action: () => Promise<void>, fallbackError: string) => {
    setError(null);
    setBusy(true);
    try {
      await action();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallbackError);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveClass = async () => {
    if (!className.trim()) {
      setError('Nama kelas wajib diisi.');
      return;
    }
    if (existingClass) {
      setError(`Kelas ${existingClass.label} sudah ada pada praktikum ini.`);
      return;
    }
    // Lab terkunci (Edit Kelas dengan sesi berjalan/selesai): tetap di lab saat ini
    const lockedRoom = roomLocked ? editingClass?.room ?? null : null;
    // Lab hanya dipilih dari daftar yang sudah ada (lab baru ditambahkan di halaman Laboratorium)
    const room = lockedRoom ?? matchedRoom;
    if (!room) {
      setError(
        rooms.length === 0
          ? 'Belum ada lab terdaftar. Tambahkan lab terlebih dahulu.'
          : 'Pilih lab dari daftar rekomendasi.'
      );
      return;
    }
    if (!onSubmitClass) return;
    await submit(
      () => onSubmitClass({ className: className.trim(), room }),
      'Gagal menyimpan kelas.'
    );
  };

  const handleSaveSession = async () => {
    if (nextSessionNumber === null) {
      setError(`Semua ${maxMeetings} pertemuan untuk kelas ini sudah dijadwalkan.`);
      return;
    }
    if (!isValidDate(date)) {
      setError('Pilih tanggal pertemuan.');
      return;
    }
    if (!isValidTime(startTime) || !isValidTime(endTime)) {
      setError('Pilih jam mulai dan jam selesai.');
      return;
    }
    if (endTime <= startTime) {
      setError('Jam selesai harus setelah jam mulai.');
      return;
    }
    if (Date.parse(`${date}T${startTime}:00+07:00`) <= Date.now()) {
      setError('Jadwal harus dimulai setelah waktu sekarang (WIB).');
      return;
    }
    if (!onSubmitSession) return;
    const sessionNumber = nextSessionNumber;
    await submit(
      () => onSubmitSession({ sessionNumber, date, startTime, endTime }),
      'Gagal menyimpan sesi.'
    );
  };

  const lockedRoomLabel = lockedClass?.room
    ? [lockedClass.room.building, lockedClass.room.name].filter(Boolean).join(' · ')
    : '';

  return (
    <View style={styles.dialog}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>
            {isSessionMode ? (editingSession ? 'Edit Sesi' : 'Tambah Sesi') : isEditMode ? 'Edit Kelas' : 'Tambah Kelas Praktikum'}
          </Text>
          <Text style={styles.subtitle}>
            {isSessionMode
              ? `${editingSession ? 'Ubah jadwal pertemuan' : 'Jadwalkan pertemuan berikutnya'} untuk kelas ${lockedClass?.label ?? ''}${
                  lockedRoomLabel ? ` di ${lockedRoomLabel}` : ''
                }.`
              : isEditMode
                ? 'Ubah nama kelas atau pindahkan kelas ke lab lain.'
                : 'Isi nama kelas dan pilih lab. Gedung mengikuti lab yang dipilih.'}
          </Text>
        </View>
        <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
          <Feather name="x" size={18} color={LaboraColors.textSecondary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.body}
        contentContainerStyle={styles.bodyContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        {error ? (
          <View style={styles.errorBox}>
            <Feather name="alert-circle" size={14} color={LaboraColors.danger} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {isSessionMode ? (
          <>
            <View style={styles.lockedRoom}>
              <Text style={styles.lockedRoomName}>
                {nextSessionNumber === null
                  ? `Semua ${maxMeetings} pertemuan sudah dijadwalkan`
                  : `Pertemuan ke-${nextSessionNumber} dari ${maxMeetings}`}
              </Text>
              <Text style={styles.hint}>Nomor pertemuan ditentukan otomatis.</Text>
            </View>

            {/* Tanggal: dipilih lewat kalender */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Tanggal *</Text>
              <TouchableOpacity
                style={styles.dateField}
                onPress={() => setDatePickerOpen(true)}
                activeOpacity={0.7}
              >
                <Feather name="calendar" size={16} color={LaboraColors.primary} />
                <Text style={styles.dateFieldText}>{formatDateIndo(date)}</Text>
                <Feather name="chevron-down" size={16} color={LaboraColors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Jam: dipilih lewat jam digital */}
            <View style={styles.row}>
              {(['start', 'end'] as const).map((target) => {
                const time = target === 'start' ? startTime : endTime;
                return (
                  <View key={target} style={[styles.fieldGroup, { flex: 1 }]}>
                    <Text style={styles.label}>
                      {target === 'start' ? 'Jam Mulai *' : 'Jam Selesai *'}
                    </Text>
                    <TouchableOpacity
                      style={styles.dateField}
                      onPress={() => setTimePickerTarget(target)}
                      activeOpacity={0.7}
                    >
                      <Feather name="clock" size={16} color={LaboraColors.primary} />
                      <Text style={[styles.dateFieldText, !time && styles.dateFieldPlaceholder]}>
                        {time ? time.replace(':', '.') : 'Pilih jam'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          </>
        ) : (
          <>
            {/* Kelas */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Kelas *</Text>
              <TextInput
                style={styles.input}
                placeholder="Contoh: A1"
                placeholderTextColor={LaboraColors.textMuted}
                value={className}
                onChangeText={setClassName}
                autoCapitalize="characters"
              />
              {existingClass ? <Text style={styles.hint}>Kelas ini sudah ada.</Text> : null}
            </View>

            {/* Lab: teks dengan rekomendasi dari halaman Laboratorium; gedung mengikuti lab */}
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Lab *</Text>
              {roomLocked ? (
                <View style={styles.lockedRoom}>
                  <Text style={styles.lockedRoomName}>
                    {[editingClass?.room?.building, editingClass?.room?.name]
                      .filter(Boolean)
                      .join(' · ') || '-'}
                  </Text>
                  <Text style={styles.hint}>{roomLockedReason}</Text>
                </View>
              ) : (
              <>
              <View style={[styles.labInputWrap, labFocused && styles.labInputWrapFocused]}>
                <TextInput
                  style={styles.labInput}
                  placeholder="Contoh: Lab Komputer 1"
                  placeholderTextColor={LaboraColors.textMuted}
                  value={labQuery}
                  onChangeText={value => { setSelectedRoomKey(''); setLabQuery(value); }}
                  onFocus={() => setLabFocused(true)}
                  onBlur={() => setLabFocused(false)}
                  autoCorrect={false}
                />
                {labQuery ? (
                  <TouchableOpacity
                    onPress={() => { setSelectedRoomKey(''); setLabQuery(''); }}
                    hitSlop={8}
                    style={styles.labClearBtn}
                  >
                    <Feather name="x" size={14} color={LaboraColors.textSecondary} />
                  </TouchableOpacity>
                ) : null}
              </View>

              {labSuggestions.length > 0 ? (
                <View style={styles.suggestionBox}>
                  {labSuggestions.map((room, idx) => (
                    <TouchableOpacity
                      key={room.key}
                      style={[styles.suggestionItem, idx > 0 && styles.roomRowDivider]}
                      onPress={() => handleSelectRoom(room)}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.roomName} numberOfLines={1}>
                        {room.name}
                        {room.building ? (
                          <Text style={styles.suggestionMeta}>{`  ·  ${room.building}`}</Text>
                        ) : null}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}

              {matchedRoom ? (
                <Text style={styles.hint}>
                  {matchedRoom.building
                    ? `Lab ditemukan · ${matchedRoom.building}`
                    : 'Lab ditemukan'}
                </Text>
              ) : null}
              {labNotFound ? (
                <Text style={styles.hint}>
                  Lab tidak ditemukan. Tambahkan dulu di halaman Laboratorium.
                </Text>
              ) : null}
              </>
              )}
            </View>
          </>
        )}
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={busy}>
          <Text style={styles.cancelText}>Batal</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.saveBtn, busy && { opacity: 0.7 }]}
          onPress={() => void (isSessionMode ? handleSaveSession() : handleSaveClass())}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.saveText}>Simpan</Text>
          )}
        </TouchableOpacity>
      </View>

      {isSessionMode ? (
        <>
          <AslabDatePickerModal
            visible={datePickerOpen}
            value={date}
            onSelect={(picked) => {
              setDate(picked);
              setError(null);
            }}
            onClose={() => setDatePickerOpen(false)}
          />
          <AslabTimePickerModal
            visible={timePickerTarget !== null}
            title={timePickerTarget === 'end' ? 'Pilih Jam Selesai' : 'Pilih Jam Mulai'}
            value={timePickerTarget === 'end' ? endTime : startTime}
            onSelect={(picked) => {
              if (timePickerTarget === 'end') setEndTime(picked);
              else setStartTime(picked);
              setError(null);
            }}
            onClose={() => setTimePickerTarget(null)}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(31, 21, 26, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
  },
  dialog: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    backgroundColor: LaboraColors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: LaboraColors.cardBorder,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 18,
    borderBottomWidth: 1,
    borderBottomColor: LaboraColors.cardBorder,
    gap: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: LaboraColors.textPrimary,
  },
  subtitle: {
    fontSize: 12.5,
    color: LaboraColors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: LaboraColors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    maxHeight: 520,
  },
  bodyContent: {
    padding: 18,
    gap: 14,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: LaboraColors.dangerSoft,
    borderWidth: 1,
    borderColor: LaboraColors.dangerBorder,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    color: LaboraColors.danger,
    fontWeight: '500',
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: LaboraColors.textPrimary,
  },
  hint: {
    fontSize: 11.5,
    color: LaboraColors.textSecondary,
  },
  input: {
    borderWidth: 1,
    borderColor: LaboraColors.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: LaboraColors.textPrimary,
    backgroundColor: LaboraColors.background,
  },
  dateField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: LaboraColors.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: LaboraColors.background,
  },
  dateFieldText: {
    flex: 1,
    fontSize: 14,
    color: LaboraColors.textPrimary,
  },
  dateFieldPlaceholder: {
    color: LaboraColors.textMuted,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  lockedRoom: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: LaboraColors.inputBorder,
    backgroundColor: LaboraColors.surfaceMuted,
    gap: 2,
  },
  lockedRoomName: {
    fontSize: 14,
    fontWeight: '600',
    color: LaboraColors.textPrimary,
  },
  labInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: LaboraColors.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: LaboraColors.background,
  },
  labInputWrapFocused: {
    borderColor: LaboraColors.primary,
  },
  labInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 14,
    color: LaboraColors.textPrimary,
  },
  labClearBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: LaboraColors.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestionBox: {
    borderWidth: 1,
    borderColor: LaboraColors.cardBorder,
    borderRadius: 12,
    backgroundColor: LaboraColors.surface,
    overflow: 'hidden',
  },
  suggestionItem: {
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  roomRowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: LaboraColors.cardBorder,
  },
  roomName: {
    fontSize: 13.5,
    fontWeight: '500',
    color: LaboraColors.textPrimary,
  },
  suggestionMeta: {
    fontSize: 12,
    fontWeight: '400',
    color: LaboraColors.textSecondary,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: LaboraColors.cardBorder,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: LaboraColors.inputBorder,
  },
  cancelText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: LaboraColors.textSecondary,
  },
  saveBtn: {
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: LaboraColors.primary,
    minWidth: 110,
    alignItems: 'center',
  },
  saveText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
