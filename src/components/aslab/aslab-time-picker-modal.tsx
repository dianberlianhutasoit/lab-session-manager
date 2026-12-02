import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Dimensions, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

const COLOR_MAROON = '#64102A';
const COLOR_MAROON_SOFT = '#FDE8EC';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

// Geometri muka jam
const DIAL_SIZE = s(244);
const CENTER = DIAL_SIZE / 2;
const ITEM_SIZE = s(34);
const OUTER_RADIUS = DIAL_SIZE / 2 - ITEM_SIZE / 2 - s(4);
const INNER_RADIUS = OUTER_RADIUS - s(40);

type Mode = 'hour' | 'minute';

interface DialItem {
  value: number;
  label: string;
  x: number;
  y: number;
  inner: boolean;
}

/** Posisi angka ke-index (0 = atas, searah jarum jam) pada lingkaran berjari-jari radius. */
function positionAt(index: number, radius: number) {
  const angle = (index / 12) * 2 * Math.PI - Math.PI / 2;
  return { x: CENTER + radius * Math.cos(angle), y: CENTER + radius * Math.sin(angle) };
}

const pad = (n: number) => String(n).padStart(2, '0');

// Jam 24 jam: lingkar luar 00–11, lingkar dalam 12–23 (seperti jam Android)
const HOUR_ITEMS: DialItem[] = Array.from({ length: 24 }, (_, h) => {
  const inner = h >= 12;
  const { x, y } = positionAt(h % 12, inner ? INNER_RADIUS : OUTER_RADIUS);
  return { value: h, label: pad(h), x, y, inner };
});

// Menit kelipatan 5
const MINUTE_ITEMS: DialItem[] = Array.from({ length: 12 }, (_, i) => {
  const { x, y } = positionAt(i, OUTER_RADIUS);
  return { value: i * 5, label: pad(i * 5), x, y, inner: false };
});

interface AslabTimePickerModalProps {
  visible: boolean;
  title?: string;
  /** Jam terpilih, format HH:MM (boleh kosong) */
  value: string;
  onSelect: (time: string) => void;
  onClose: () => void;
}

/**
 * Pemilih jam bergaya muka jam: ketuk jam (24 jam), lalu otomatis pindah ke menit.
 * Tampilan kartu & tombol mengikuti kalender "Pilih Tanggal".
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
  const [mode, setMode] = useState<Mode>('hour');

  const items = mode === 'hour' ? HOUR_ITEMS : MINUTE_ITEMS;
  const selected = items.find((item) => item.value === (mode === 'hour' ? hour : minute));

  const handlePick = (item: DialItem) => {
    if (mode === 'hour') {
      setHour(item.value);
      setMode('minute'); // lanjut pilih menit
    } else {
      setMinute(item.value);
    }
  };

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

        {/* Tampilan jam terpilih: ketuk jam/menit untuk berpindah mode */}
        <View style={styles.readoutRow}>
          <TouchableOpacity
            style={[styles.readoutBox, mode === 'hour' && styles.readoutBoxActive]}
            onPress={() => setMode('hour')}
            activeOpacity={0.7}
          >
            <Text style={[styles.readoutText, mode === 'hour' && styles.readoutTextActive]}>
              {pad(hour)}
            </Text>
          </TouchableOpacity>
          <Text style={styles.readoutColon}>:</Text>
          <TouchableOpacity
            style={[styles.readoutBox, mode === 'minute' && styles.readoutBoxActive]}
            onPress={() => setMode('minute')}
            activeOpacity={0.7}
          >
            <Text style={[styles.readoutText, mode === 'minute' && styles.readoutTextActive]}>
              {pad(minute)}
            </Text>
          </TouchableOpacity>
        </View>
        <Text style={styles.modeHint}>{mode === 'hour' ? 'Pilih jam' : 'Pilih menit'}</Text>

        {/* Muka jam */}
        <View style={styles.dial}>
          <Svg width={DIAL_SIZE} height={DIAL_SIZE} style={StyleSheet.absoluteFill}>
            {selected ? (
              <Line
                x1={CENTER}
                y1={CENTER}
                x2={selected.x}
                y2={selected.y}
                stroke={COLOR_MAROON}
                strokeWidth={2}
              />
            ) : null}
            <Circle cx={CENTER} cy={CENTER} r={s(4)} fill={COLOR_MAROON} />
          </Svg>

          {items.map((item) => {
            const isSelected = selected?.value === item.value;
            return (
              <TouchableOpacity
                key={`${mode}-${item.value}`}
                style={[
                  styles.dialItem,
                  { left: item.x - ITEM_SIZE / 2, top: item.y - ITEM_SIZE / 2 },
                  isSelected && styles.dialItemSelected,
                ]}
                onPress={() => handlePick(item)}
                activeOpacity={0.7}
              >
                <Text
                  style={[
                    styles.dialItemText,
                    item.inner && styles.dialItemTextInner,
                    isSelected && styles.dialItemTextSelected,
                  ]}
                >
                  {item.label}
                </Text>
              </TouchableOpacity>
            );
          })}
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
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: s(14),
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    marginBottom: s(12),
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

  readoutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(6),
  },
  readoutBox: {
    paddingHorizontal: s(14),
    paddingVertical: s(6),
    borderRadius: s(12),
    backgroundColor: '#F1F5F9',
  },
  readoutBoxActive: {
    backgroundColor: COLOR_MAROON_SOFT,
  },
  readoutText: {
    fontSize: s(30),
    fontWeight: '700',
    color: COLOR_TEXT_MUTED,
  },
  readoutTextActive: {
    color: COLOR_MAROON,
  },
  readoutColon: {
    fontSize: s(28),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  modeHint: {
    textAlign: 'center',
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(6),
    marginBottom: s(10),
  },

  dial: {
    alignSelf: 'center',
    width: DIAL_SIZE,
    height: DIAL_SIZE,
    borderRadius: DIAL_SIZE / 2,
    backgroundColor: '#F8F4F5',
    marginBottom: s(14),
  },
  dialItem: {
    position: 'absolute',
    width: ITEM_SIZE,
    height: ITEM_SIZE,
    borderRadius: ITEM_SIZE / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialItemSelected: {
    backgroundColor: COLOR_MAROON,
  },
  dialItemText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  dialItemTextInner: {
    fontSize: s(11.5),
    color: COLOR_TEXT_MUTED,
  },
  dialItemTextSelected: {
    color: '#FFFFFF',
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
