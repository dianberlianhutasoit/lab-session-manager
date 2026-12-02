import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import {
  Dimensions,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

const COLOR_MAROON = '#64102A';
const COLOR_MAROON_SOFT = '#FDE8EC';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

// Roda digital: tinggi tiap angka & jumlah baris yang terlihat (ganjil agar ada baris tengah)
const ITEM_HEIGHT = s(44);
const VISIBLE_ROWS = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ROWS;
const WHEEL_PADDING = ITEM_HEIGHT * Math.floor(VISIBLE_ROWS / 2);

const pad = (n: number) => String(n).padStart(2, '0');
const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);

interface AslabTimePickerModalProps {
  visible: boolean;
  title?: string;
  /** Jam terpilih, format HH:MM (boleh kosong) */
  value: string;
  onSelect: (time: string) => void;
  onClose: () => void;
}

/**
 * Pemilih jam digital: dua roda (jam 00–23 & menit 00–59) yang digeser ke atas/bawah.
 * Angka di pita tengah adalah nilai terpilih. Tampilan kartu & tombol mengikuti kalender "Pilih Tanggal".
 */
export function AslabTimePickerModal({
  visible,
  title = 'Pilih Jam',
  value,
  onSelect,
  onClose,
}: AslabTimePickerModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {visible ? (
        <TimePickerContent title={title} value={value} onSelect={onSelect} onClose={onClose} />
      ) : null}
    </Modal>
  );
}

function TimePickerContent({
  title,
  value,
  onSelect,
  onClose,
}: Omit<AslabTimePickerModalProps, 'visible'> & { title: string }) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  const [hour, setHour] = useState<number>(match ? Number(match[1]) : 8);
  const [minute, setMinute] = useState<number>(match ? Number(match[2]) : 0);

  const handleConfirm = () => {
    onSelect(`${pad(hour)}:${pad(minute)}`);
    onClose();
  };

  return (
    <TouchableOpacity style={styles.modalOverlay} activeOpacity={1} onPress={onClose}>
      <View style={styles.card} onStartShouldSetResponder={() => true}>
        <View style={styles.headerRow}>
          <View style={styles.titleWrap}>
            <Ionicons name="time-outline" size={20} color={COLOR_MAROON} />
            <Text style={styles.title}>{title}</Text>
          </View>
          <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={22} color={COLOR_TEXT_MUTED} />
          </TouchableOpacity>
        </View>

        <View style={styles.columnLabels}>
          <Text style={styles.columnLabel}>Jam</Text>
          <View style={styles.colonSpacer} />
          <Text style={styles.columnLabel}>Menit</Text>
        </View>

        <View style={styles.wheelArea}>
          {/* Pita tengah penanda nilai terpilih */}
          <View pointerEvents="none" style={styles.selectionBand} />

          <Wheel values={HOURS} selected={hour} onChange={setHour} />
          <Text style={styles.colon}>:</Text>
          <Wheel values={MINUTES} selected={minute} onChange={setMinute} />
        </View>

        <View style={styles.footerRow}>
          <TouchableOpacity style={styles.cancelBtn} onPress={onClose} activeOpacity={0.7}>
            <Text style={styles.cancelBtnText}>Batal</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.confirmBtn} onPress={handleConfirm} activeOpacity={0.7}>
            <Text style={styles.confirmBtnText}>Pilih</Text>
          </TouchableOpacity>
        </View>
      </View>
    </TouchableOpacity>
  );
}

interface WheelProps {
  values: number[];
  selected: number;
  onChange: (value: number) => void;
}

/** Satu kolom roda yang berhenti tepat di tiap angka (snap). */
function Wheel({ values, selected, onChange }: WheelProps) {
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const initialIndex = Math.max(0, values.indexOf(selected));

  const settle = (offsetY: number) => {
    const index = Math.min(values.length - 1, Math.max(0, Math.round(offsetY / ITEM_HEIGHT)));
    if (values[index] !== selected) onChange(values[index]);
  };

  const handleScrollEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    settle(event.nativeEvent.contentOffset.y);
  };

  // Ketuk angka untuk langsung menggulir ke angka tersebut
  const scrollToIndex = (index: number) => {
    scrollRef.current?.scrollTo({ y: index * ITEM_HEIGHT, animated: true });
    onChange(values[index]);
  };

  return (
    <View style={styles.wheel}>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        contentOffset={{ x: 0, y: initialIndex * ITEM_HEIGHT }}
        // Cadangan untuk Android: pastikan roda langsung berada di nilai awal
        onLayout={() =>
          scrollRef.current?.scrollTo({ y: initialIndex * ITEM_HEIGHT, animated: false })
        }
        contentContainerStyle={{ paddingVertical: WHEEL_PADDING }}
        onMomentumScrollEnd={handleScrollEnd}
        onScrollEndDrag={(event) => {
          // Bila jari dilepas tanpa momentum, onMomentumScrollEnd tidak terpanggil
          const velocity = event.nativeEvent.velocity?.y ?? 0;
          if (Math.abs(velocity) < 0.05) handleScrollEnd(event);
        }}
        nestedScrollEnabled
      >
        {values.map((v, index) => {
          const isSelected = v === selected;
          return (
            <TouchableOpacity
              key={v}
              style={styles.wheelItem}
              onPress={() => scrollToIndex(index)}
              activeOpacity={0.6}
            >
              <Text style={[styles.wheelText, isSelected && styles.wheelTextSelected]}>{pad(v)}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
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
  card: {
    width: '100%',
    maxWidth: s(320),
    backgroundColor: '#FFFFFF',
    borderRadius: s(20),
    padding: s(18),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 16,
    elevation: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: s(14),
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: s(10),
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(8),
  },
  title: {
    fontSize: s(15),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },

  columnLabels: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginBottom: s(4),
  },
  columnLabel: {
    width: s(84),
    textAlign: 'center',
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
  },
  colonSpacer: {
    width: s(24),
  },

  wheelArea: {
    height: WHEEL_HEIGHT,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: s(14),
  },
  selectionBand: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: WHEEL_PADDING,
    height: ITEM_HEIGHT,
    borderRadius: s(12),
    backgroundColor: COLOR_MAROON_SOFT,
  },
  wheel: {
    width: s(84),
    height: WHEEL_HEIGHT,
  },
  wheelItem: {
    height: ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelText: {
    fontSize: s(20),
    fontWeight: '500',
    color: '#94A3B8',
  },
  wheelTextSelected: {
    fontSize: s(26),
    fontWeight: '700',
    color: COLOR_MAROON,
  },
  colon: {
    width: s(24),
    textAlign: 'center',
    fontSize: s(26),
    fontWeight: '700',
    color: COLOR_MAROON,
  },

  // Tombol bawah mengikuti kalender (rata kanan, kecil, dipisah garis tipis)
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: s(10),
    paddingTop: s(10),
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  cancelBtn: {
    paddingVertical: s(8),
    paddingHorizontal: s(14),
    borderRadius: s(12),
    backgroundColor: '#F1F5F9',
  },
  cancelBtnText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
  },
  confirmBtn: {
    paddingVertical: s(8),
    paddingHorizontal: s(16),
    borderRadius: s(12),
    backgroundColor: COLOR_MAROON,
  },
  confirmBtnText: {
    fontSize: s(13),
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
