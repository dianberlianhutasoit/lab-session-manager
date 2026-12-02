import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import {
  Dimensions,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_BORDER = '#E2E8F0';

export interface SelectOption {
  value: string;
  label: string;
  subLabel?: string;
}

type IconName = keyof typeof Ionicons.glyphMap;

/**
 * Field pilihan bergaya dropdown untuk halaman aslab:
 * label (ikon + teks) di kiri, nilai + chevron di kanan, membuka daftar opsi dalam modal.
 */
export function AslabSelectField({
  icon,
  label,
  value,
  placeholder,
  options,
  onChange,
  disabled,
  searchable,
  labelWidth = s(108),
}: {
  icon: IconName;
  label: string;
  value: string;
  placeholder: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  searchable?: boolean;
  labelWidth?: number;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = options.find((o) => o.value === value);

  const visibleOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => `${o.label} ${o.subLabel ?? ''}`.toLowerCase().includes(q));
  }, [options, query]);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  return (
    <>
      <View style={styles.fieldRow}>
        <View style={[styles.fieldLabelWrap, { width: labelWidth }]}>
          <Ionicons name={icon} size={16} color={COLOR_TEXT_DARK} />
          <Text style={styles.fieldLabel}>{label}</Text>
        </View>
        <TouchableOpacity
          style={[styles.fieldSelect, disabled && styles.fieldSelectDisabled]}
          onPress={() => setOpen(true)}
          disabled={disabled}
          activeOpacity={0.8}
        >
          <Text style={[styles.fieldValue, !selected && styles.fieldPlaceholder]} numberOfLines={1}>
            {selected ? selected.label : placeholder}
          </Text>
          <Ionicons name="chevron-down" size={16} color={COLOR_TEXT_MUTED} />
        </TouchableOpacity>
      </View>

      <Modal visible={open} transparent animationType="fade" onRequestClose={close}>
        <Pressable style={styles.modalOverlay} onPress={close}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Pilih {label}</Text>
              <TouchableOpacity onPress={close} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Ionicons name="close" size={20} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            </View>
            {searchable ? (
              <View style={styles.searchBox}>
                <Ionicons name="search-outline" size={16} color={COLOR_TEXT_MUTED} />
                <TextInput
                  style={styles.searchInput}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Cari..."
                  placeholderTextColor="#94A3B8"
                />
              </View>
            ) : null}
            <FlatList
              data={visibleOptions}
              keyExtractor={(o) => o.value}
              style={{ maxHeight: s(360) }}
              keyboardShouldPersistTaps="handled"
              ListEmptyComponent={<Text style={styles.modalEmpty}>Tidak ada pilihan.</Text>}
              renderItem={({ item }) => {
                const active = item.value === value;
                return (
                  <TouchableOpacity
                    style={[styles.optionItem, active && styles.optionItemActive]}
                    onPress={() => {
                      onChange(item.value);
                      close();
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.optionText, active && styles.optionTextActive]} numberOfLines={1}>
                        {item.label}
                      </Text>
                      {item.subLabel ? <Text style={styles.optionSub}>{item.subLabel}</Text> : null}
                    </View>
                    {active ? <Ionicons name="checkmark" size={18} color={COLOR_MAROON} /> : null}
                  </TouchableOpacity>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  fieldRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
  },
  fieldLabelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(6),
  },
  fieldLabel: {
    fontSize: s(13),
    fontWeight: '500',
    color: COLOR_TEXT_DARK,
  },
  fieldSelect: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(6),
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    borderRadius: s(12),
    paddingHorizontal: s(12),
    paddingVertical: s(10),
    backgroundColor: '#FFFFFF',
  },
  fieldSelectDisabled: {
    backgroundColor: '#F8FAFC',
  },
  fieldValue: {
    flex: 1,
    fontSize: s(12.5),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  fieldPlaceholder: {
    color: '#94A3B8',
    fontWeight: '500',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: s(24),
  },
  modalCard: {
    width: '100%',
    maxWidth: s(360),
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    padding: s(18),
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: s(12),
    marginBottom: s(10),
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalTitle: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    borderRadius: s(14),
    paddingHorizontal: s(12),
    marginBottom: s(10),
  },
  searchInput: {
    flex: 1,
    fontSize: s(13),
    color: COLOR_TEXT_DARK,
    paddingVertical: s(9),
  },
  modalEmpty: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    textAlign: 'center',
    paddingVertical: s(16),
  },
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: s(8),
    paddingVertical: s(11),
    paddingHorizontal: s(12),
    borderRadius: s(12),
    backgroundColor: '#F8FAFC',
    marginBottom: s(6),
  },
  optionItemActive: {
    backgroundColor: '#FFF5F6',
  },
  optionText: {
    fontSize: s(13),
    fontWeight: '500',
    color: COLOR_TEXT_DARK,
  },
  optionTextActive: {
    color: COLOR_MAROON,
    fontWeight: '700',
  },
  optionSub: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
    marginTop: s(1),
  },
});
