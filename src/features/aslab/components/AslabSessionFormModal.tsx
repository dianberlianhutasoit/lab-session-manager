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
  toLocalDateStr,
} from '@/components/aslab/aslab-date-picker-modal';
import { AslabTimePickerModal } from '@/components/aslab/aslab-time-picker-modal';
import { LaboraColors } from '@/constants/theme';

/** Ruangan lab yang sudah pernah dipakai kelas (nama + titik geofence). */
export interface RoomOption {
  key: string;
  name: string;
  address: string;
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

export interface SessionFormValues {
  sessionNumber: number;
  className: string;
  /** Terisi bila kelas sudah ada; kosong berarti kelas baru dibuat. */
  existingLabId?: string;
  /** Ruangan untuk kelas baru. */
  room: RoomOption | null;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:MM
  endTime: string; // HH:MM
}

interface AslabSessionFormModalProps {
  visible: boolean;
  totalMeetings?: number;
  classes: ClassOption[];
  rooms: RoomOption[];
  /** Pertemuan yang sudah dijadwalkan, untuk mencegah duplikat & menyarankan nomor berikutnya. */
  takenSessions: { labId: string; sessionNumber: number }[];
  onClose: () => void;
  onSubmit: (values: SessionFormValues) => Promise<void>;
}

export function AslabSessionFormModal(props: AslabSessionFormModalProps) {
  const { visible, onClose } = props;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <SessionFormContent key={visible ? 'open' : 'closed'} {...props} />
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
  onClose,
  onSubmit,
}: AslabSessionFormModalProps) {
  const maxMeetings = totalMeetings && totalMeetings > 0 ? totalMeetings : 50;

  const [sessionNumber, setSessionNumber] = useState('1');
  const [className, setClassName] = useState('');
  // Lab: kolom teks dengan rekomendasi dari daftar lab yang sudah ada
  const [labQuery, setLabQuery] = useState('');
  const [labFocused, setLabFocused] = useState(false);
  const [date, setDate] = useState(() => toLocalDateStr(new Date()));
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [timePickerTarget, setTimePickerTarget] = useState<'start' | 'end' | null>(null);
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const matchedClass = classes.find(
    (c) => c.label.trim().toLowerCase() === className.trim().toLowerCase()
  );

  const normalizedLab = labQuery.trim().toLowerCase();
  // Lab dianggap "ditemukan" bila namanya sama persis (tanpa beda huruf besar/kecil)
  const matchedRoom = normalizedLab
    ? rooms.find((r) => r.name.trim().toLowerCase() === normalizedLab) ?? null
    : null;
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

  const nextNumberFor = (labId: string) => {
    const used = new Set(
      takenSessions.filter((t) => t.labId === labId).map((t) => t.sessionNumber)
    );
    for (let n = 1; n <= maxMeetings; n += 1) if (!used.has(n)) return n;
    return maxMeetings;
  };

  const handleSelectClass = (option: ClassOption) => {
    setClassName(option.label);
    setSessionNumber(String(nextNumberFor(option.labId)));
    setError(null);
  };

  const handleSave = async () => {
    const number = Number.parseInt(sessionNumber, 10);
    if (Number.isNaN(number) || number < 1 || number > maxMeetings) {
      setError(`Pertemuan ke- harus di antara 1 dan ${maxMeetings}.`);
      return;
    }
    if (!className.trim()) {
      setError('Nama kelas wajib diisi.');
      return;
    }
    if (
      matchedClass &&
      takenSessions.some((t) => t.labId === matchedClass.labId && t.sessionNumber === number)
    ) {
      setError(`Pertemuan ke-${number} untuk kelas ${matchedClass.label} sudah dijadwalkan.`);
      return;
    }

    // Lab hanya dipilih dari daftar yang sudah ada (lab baru ditambahkan di halaman lain)
    let room: RoomOption | null = null;
    if (!matchedClass) {
      if (!matchedRoom) {
        setError(
          rooms.length === 0
            ? 'Belum ada lab terdaftar. Tambahkan lab terlebih dahulu.'
            : 'Pilih lab dari daftar rekomendasi.'
        );
        return;
      }
      room = matchedRoom;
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

    setError(null);
    setBusy(true);
    try {
      await onSubmit({
        sessionNumber: number,
        className: matchedClass ? matchedClass.label : className.trim(),
        existingLabId: matchedClass?.labId,
        room,
        date,
        startTime,
        endTime,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan jadwal kelas.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.dialog}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Tambah Kelas Praktikum</Text>
          <Text style={styles.subtitle}>
            Jadwalkan satu pertemuan: kelas, lab, tanggal, dan jam pelaksanaan.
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
          {classes.length > 0 ? (
            <View style={styles.chipRow}>
              {classes.map((option) => {
                const active = matchedClass?.labId === option.labId;
                return (
                  <TouchableOpacity
                    key={option.labId}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => handleSelectClass(option)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {option.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
          {className.trim() && !matchedClass ? (
            <Text style={styles.hint}>Kelas baru akan dibuat.</Text>
          ) : null}
        </View>

        {/* Pertemuan ke */}
        <View style={styles.fieldGroup}>
          <Text style={styles.label}>Pertemuan Ke- *</Text>
          <View style={styles.inputWithSuffix}>
            <TextInput
              style={styles.suffixInput}
              keyboardType="number-pad"
              value={sessionNumber}
              onChangeText={(t) => setSessionNumber(t.replace(/[^0-9]/g, ''))}
              maxLength={2}
            />
            <Text style={styles.suffixText}>dari {maxMeetings}</Text>
          </View>
        </View>

        {/* Lab */}
        <View style={styles.fieldGroup}>
          <Text style={styles.label}>Lab *</Text>
          {matchedClass ? (
            <View style={styles.lockedRoom}>
              <Text style={styles.lockedRoomName}>{matchedClass.room?.name ?? '-'}</Text>
              <Text style={styles.hint}>Lab mengikuti kelas {matchedClass.label}.</Text>
            </View>
          ) : (
            <>
              <View style={[styles.labInputWrap, labFocused && styles.labInputWrapFocused]}>
                <TextInput
                  style={styles.labInput}
                  placeholder="Contoh: A, B, AP"
                  placeholderTextColor={LaboraColors.textMuted}
                  value={labQuery}
                  onChangeText={setLabQuery}
                  onFocus={() => setLabFocused(true)}
                  onBlur={() => setLabFocused(false)}
                  autoCorrect={false}
                />
                {labQuery ? (
                  <TouchableOpacity
                    onPress={() => setLabQuery('')}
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
                      onPress={() => {
                        setLabQuery(room.name);
                        setError(null);
                      }}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.roomName} numberOfLines={1}>
                        {room.name}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}

              {matchedRoom ? (
                <Text style={styles.hint}>
                  Lab ditemukan
                </Text>
              ) : null}
              {labNotFound ? <Text style={styles.hint}>Lab tidak ditemukan</Text> : null}
            </>
          )}

        </View>

        {/* Tanggal: dipilih lewat kalender (sama seperti filter di halaman Jadwal) */}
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

        {/* Jam: dipilih lewat tampilan muka jam */}
        <View style={styles.row}>
          {(['start', 'end'] as const).map((target) => {
            const time = target === 'start' ? startTime : endTime;
            return (
              <View key={target} style={[styles.fieldGroup, { flex: 1 }]}>
                <Text style={styles.label}>{target === 'start' ? 'Jam Mulai *' : 'Jam Selesai *'}</Text>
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
      </ScrollView>

      <View style={styles.footer}>
        <TouchableOpacity style={styles.cancelBtn} onPress={onClose} disabled={busy}>
          <Text style={styles.cancelText}>Batal</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.saveBtn, busy && { opacity: 0.7 }]}
          onPress={() => void handleSave()}
          disabled={busy}
        >
          {busy ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.saveText}>Simpan</Text>
          )}
        </TouchableOpacity>
      </View>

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
  inputWithSuffix: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderColor: LaboraColors.inputBorder,
    borderRadius: 12,
    paddingHorizontal: 12,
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
  suffixInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 14,
    color: LaboraColors.textPrimary,
  },
  suffixText: {
    fontSize: 13,
    color: LaboraColors.textSecondary,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: LaboraColors.inputBorder,
    backgroundColor: LaboraColors.background,
  },
  chipActive: {
    backgroundColor: LaboraColors.primary,
    borderColor: LaboraColors.primary,
  },
  chipText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: LaboraColors.textPrimary,
  },
  chipTextActive: {
    color: '#FFFFFF',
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
