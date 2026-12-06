import { Ionicons } from '@expo/vector-icons';
import { router, type Href } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import { Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { useAslab } from '@/features/aslab/aslab-context';
import {
  FINE_STATUS_LABEL,
  formatRupiah,
  formatShortDate,
  normalizeFineStatus,
  summarizeFines,
  type NormalizedFineStatus,
} from '@/features/aslab/aslab-dashboard-helpers';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
// Skala ukuran layar
const s = (val: number) => Math.round(val * SCALE);

const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';

type StatusFilter = 'all' | NormalizedFineStatus;

const STATUS_STYLE: Record<NormalizedFineStatus, { color: string; bg: string }> = {
  paid: { color: '#16A34A', bg: '#EAF8EC' },
  unpaid: { color: '#DC2626', bg: '#FEE2E2' },
  waived: { color: '#475569', bg: '#F1F5F9' },
};

// Halaman keuangan aslab
export default function AslabKeuanganScreen() {
  const { fines, users, labs } = useAslab();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);
  const labMap = useMemo(() => new Map(labs.map((l) => [l.id, l])), [labs]);

  const sortedFines = useMemo(
    () =>
      [...fines].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [fines]
  );

  const summary = useMemo(() => summarizeFines(sortedFines), [sortedFines]);

  const visibleFines = useMemo(
    () =>
      statusFilter === 'all'
        ? sortedFines
        : sortedFines.filter((f) => normalizeFineStatus(f.status) === statusFilter),
    [sortedFines, statusFilter]
  );

  // Kembali ke sebelumnya
  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(aslab)' as Href);
  };

  const statusFilters: { key: StatusFilter; label: string }[] = [
    { key: 'all', label: 'Semua' },
    { key: 'unpaid', label: 'Belum Bayar' },
    { key: 'paid', label: 'Lunas' },
    { key: 'waived', label: 'Dibebaskan' },
  ];

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader variant="page" title="Keuangan Denda" onBack={goBack} />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Total denda diterbitkan</Text>
          <Text style={styles.summaryAmount}>{formatRupiah(summary.issued)}</Text>
          <Text style={styles.summarySub}>{summary.count} tagihan</Text>

          <View style={styles.summaryDivider} />

          <View style={styles.summaryRow}>
            {(['paid', 'unpaid', 'waived'] as NormalizedFineStatus[]).map((key) => (
              <View key={key} style={styles.summaryCol}>
                <Text style={styles.summaryColLabel}>{FINE_STATUS_LABEL[key]}</Text>
                <Text style={styles.summaryColValue} numberOfLines={1}>
                  {formatRupiah(summary[key])}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.statusRow}
        >
          {statusFilters.map((f) => {
            const active = statusFilter === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => setStatusFilter(f.key)}
                activeOpacity={0.8}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>{f.label}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {visibleFines.length === 0 ? (
          <View style={styles.emptyBox}>
            <Ionicons name="receipt-outline" size={40} color="#CBD5E1" />
            <Text style={styles.emptyText}>Belum ada catatan denda pada rentang ini.</Text>
          </View>
        ) : (
          <View style={styles.list}>
            {visibleFines.map((fine) => {
              const status = normalizeFineStatus(fine.status);
              const st = STATUS_STYLE[status];
              const lab = fine.labId ? labMap.get(fine.labId) : undefined;
              return (
                <View key={fine.id} style={styles.fineCard}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.fineName} numberOfLines={1}>
                      {userMap.get(fine.studentId)?.name ?? fine.studentId}
                    </Text>
                    <Text style={styles.fineMeta} numberOfLines={1}>
                      {lab?.name ?? 'Laboratorium'} · {formatShortDate(fine.createdAt)}
                    </Text>
                    {fine.reason ? (
                      <Text style={styles.fineReason} numberOfLines={1}>
                        {fine.reason}
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.fineRight}>
                    <Text style={styles.fineAmount}>{formatRupiah(fine.amount)}</Text>
                    <View style={[styles.statusTag, { backgroundColor: st.bg }]}>
                      <Text style={[styles.statusTagText, { color: st.color }]}>
                        {FINE_STATUS_LABEL[status]}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  scrollContent: {
    paddingBottom: s(40),
  },
  pill: {
    paddingVertical: s(7),
    paddingHorizontal: s(14),
    borderRadius: s(20),
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
  },
  pillActive: {
    backgroundColor: COLOR_MAROON,
    borderColor: COLOR_MAROON,
  },
  pillText: {
    fontSize: s(12.5),
    fontWeight: '600',
    color: COLOR_TEXT_MUTED,
  },
  pillTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  summaryCard: {
    marginHorizontal: s(16),
    marginTop: s(14),
    padding: s(16),
    borderRadius: s(18),
    backgroundColor: COLOR_MAROON,
  },
  summaryLabel: {
    fontSize: s(12.5),
    color: 'rgba(255, 255, 255, 0.8)',
  },
  summaryAmount: {
    fontSize: s(26),
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: s(2),
  },
  summarySub: {
    fontSize: s(12),
    color: 'rgba(255, 255, 255, 0.75)',
    marginTop: s(2),
  },
  summaryDivider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.15)',
    marginVertical: s(12),
  },
  summaryRow: {
    flexDirection: 'row',
  },
  summaryCol: {
    flex: 1,
  },
  summaryColLabel: {
    fontSize: s(11),
    color: 'rgba(255, 255, 255, 0.75)',
  },
  summaryColValue: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: '#FFFFFF',
    marginTop: s(2),
  },
  statusRow: {
    gap: s(8),
    paddingHorizontal: s(16),
    paddingVertical: s(14),
  },
  list: {
    paddingHorizontal: s(16),
    gap: s(10),
  },
  fineCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    padding: s(12),
    borderRadius: s(14),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#F1F5F9',
    shadowColor: '#64748B',
    shadowOffset: { width: 0, height: 1.5 },
    shadowOpacity: 0.04,
    shadowRadius: 5,
    elevation: 1.5,
  },
  fineName: {
    fontSize: s(14),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  fineMeta: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(2),
  },
  fineReason: {
    fontSize: s(11.5),
    color: '#94A3B8',
    marginTop: s(2),
  },
  fineRight: {
    alignItems: 'flex-end',
    gap: s(4),
  },
  fineAmount: {
    fontSize: s(13.5),
    fontWeight: '700',
    color: COLOR_TEXT_DARK,
  },
  statusTag: {
    paddingHorizontal: s(8),
    paddingVertical: s(2),
    borderRadius: s(6),
  },
  statusTagText: {
    fontSize: s(10.5),
    fontWeight: '700',
  },
  emptyBox: {
    alignItems: 'center',
    gap: s(8),
    paddingVertical: s(32),
  },
  emptyText: {
    fontSize: s(13),
    color: COLOR_TEXT_MUTED,
    fontStyle: 'italic',
  },
});
