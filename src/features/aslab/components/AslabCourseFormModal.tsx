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

import { LaboraColors } from '@/constants/theme';
import type { CourseDoc } from '@/types';
import type { CourseFormInput } from '../types';

interface AslabCourseFormModalProps {
  visible: boolean;
  initialData?: CourseDoc | null;
  onClose: () => void;
  onSubmit: (input: CourseFormInput) => Promise<void>;
}

const DEFAULT_MEETINGS = 10;
const DEFAULT_GRACE_MINUTES = 15;
const DEFAULT_FINE = 10000;

// Modal formulir praktikum
export function AslabCourseFormModal(props: AslabCourseFormModalProps) {
  const { visible, initialData, onClose } = props;
  const formKey = `${visible ? 'open' : 'closed'}-${initialData?.id ?? 'new'}`;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <CourseFormContent key={formKey} {...props} />
      </View>
    </Modal>
  );
}

// Ambil angka saja
function digitsOnly(text: string) {
  return text.replace(/[^0-9]/g, '');
}

// Isi formulir praktikum
function CourseFormContent({ initialData, onClose, onSubmit }: AslabCourseFormModalProps) {
  const isEditing = Boolean(initialData);
  const [name, setName] = useState(initialData?.name ?? '');
  const [totalMeetings, setTotalMeetings] = useState(
    String(initialData?.totalMeetings ?? DEFAULT_MEETINGS)
  );
  const [gracePeriodMinutes, setGracePeriodMinutes] = useState(
    String(initialData?.attendanceConfig?.gracePeriodMinutes ?? DEFAULT_GRACE_MINUTES)
  );
  const [lateFineAmount, setLateFineAmount] = useState(
    String(initialData?.attendanceConfig?.lateFineAmount ?? DEFAULT_FINE)
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Simpan data praktikum
  const handleSave = async () => {
    const meetings = Number.parseInt(totalMeetings, 10);
    const grace = Number.parseInt(gracePeriodMinutes, 10);
    const fine = Number.parseInt(lateFineAmount, 10);

    if (!name.trim()) {
      setError('Nama mata kuliah wajib diisi.');
      return;
    }
    if (Number.isNaN(meetings) || meetings < 1 || meetings > 50) {
      setError('Jumlah pertemuan harus di antara 1 dan 50.');
      return;
    }
    if (Number.isNaN(grace) || grace < 0) {
      setError('Toleransi keterlambatan minimal 0 menit.');
      return;
    }
    if (Number.isNaN(fine) || fine < 0) {
      setError('Nominal denda tidak boleh negatif.');
      return;
    }

    setError(null);
    setBusy(true);
    try {
      await onSubmit({
        name: name.trim(),
        totalMeetings: meetings,
        gracePeriodMinutes: grace,
        lateFineAmount: fine,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan praktikum.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.dialog}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{isEditing ? 'Edit Praktikum' : 'Tambah Praktikum'}</Text>
          <Text style={styles.subtitle}>
            Atur mata kuliah, jumlah pertemuan, serta aturan keterlambatan dan denda.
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

        <View style={styles.fieldGroup}>
          <Text style={styles.label}>Nama Mata Kuliah *</Text>
          <TextInput
            style={styles.input}
            placeholder="Contoh: Basis Data"
            placeholderTextColor={LaboraColors.textMuted}
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
          />
        </View>

        <View style={styles.fieldGroup}>
          <Text style={styles.label}>Jumlah Pertemuan *</Text>
          <View style={styles.inputWithSuffix}>
            <TextInput
              style={styles.suffixInput}
              keyboardType="number-pad"
              placeholder="10"
              placeholderTextColor={LaboraColors.textMuted}
              value={totalMeetings}
              onChangeText={(t) => setTotalMeetings(digitsOnly(t))}
              maxLength={2}
            />
            <Text style={styles.suffixText}>pertemuan</Text>
          </View>
        </View>

        <View style={styles.configCard}>
          <View style={styles.configHeader}>
            <Feather name="clock" size={15} color={LaboraColors.primary} />
            <Text style={styles.configTitle}>Aturan Keterlambatan & Denda</Text>
          </View>
          <View style={styles.row}>
            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.label}>Toleransi *</Text>
              <View style={styles.inputWithSuffix}>
                <TextInput
                  style={styles.suffixInput}
                  keyboardType="number-pad"
                  placeholder="15"
                  placeholderTextColor={LaboraColors.textMuted}
                  value={gracePeriodMinutes}
                  onChangeText={(t) => setGracePeriodMinutes(digitsOnly(t))}
                  maxLength={3}
                />
                <Text style={styles.suffixText}>menit</Text>
              </View>
            </View>
            <View style={[styles.fieldGroup, { flex: 1 }]}>
              <Text style={styles.label}>Denda *</Text>
              <View style={styles.inputWithSuffix}>
                <Text style={styles.prefixText}>Rp</Text>
                <TextInput
                  style={styles.suffixInput}
                  keyboardType="number-pad"
                  placeholder="10000"
                  placeholderTextColor={LaboraColors.textMuted}
                  value={lateFineAmount}
                  onChangeText={(t) => setLateFineAmount(digitsOnly(t))}
                  maxLength={9}
                />
              </View>
            </View>
          </View>
          <Text style={styles.configHint}>
            Denda dikenakan bila praktikan hadir melewati batas toleransi.
          </Text>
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
            <Text style={styles.saveText}>{isEditing ? 'Simpan Perubahan' : 'Tambah Praktikum'}</Text>
          )}
        </TouchableOpacity>
      </View>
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
    maxHeight: 500,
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
  prefixText: {
    fontSize: 14,
    fontWeight: '600',
    color: LaboraColors.textSecondary,
  },
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  configCard: {
    padding: 14,
    borderRadius: 14,
    backgroundColor: LaboraColors.primarySoft,
    borderWidth: 1,
    borderColor: LaboraColors.primaryBorder,
    gap: 10,
  },
  configHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  configTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: LaboraColors.primary,
  },
  configHint: {
    fontSize: 11.5,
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
    minWidth: 124,
    alignItems: 'center',
  },
  saveText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
