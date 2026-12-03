import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { AslabHeader } from '@/components/aslab/aslab-header';
import { AslabSelectField, type SelectOption } from '@/components/aslab/aslab-select-field';
import { useSessionContext } from '@/context/session-context';
import { useAslab } from '@/features/aslab/aslab-context';
import { formatLabPlace } from '@/features/aslab/lab-place';
import type { LabMemberDoc } from '@/types';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SCALE = Math.min(Math.max(SCREEN_WIDTH / 402, 0.85), 1.25);
const s = (val: number) => Math.round(val * SCALE);

// Token warna mengikuti halaman aslab lain (gaya asprak)
const COLOR_BG = '#FBF9F9';
const COLOR_MAROON = '#64102A';
const COLOR_TEXT_DARK = '#1E293B';
const COLOR_TEXT_MUTED = '#64748B';
const COLOR_BORDER = '#E2E8F0';
const COLOR_CARD_BORDER = '#F1E9E9';

type RoleTab = LabMemberDoc['role'];

interface MemberRow {
  id: string;
  userId: string;
  labId: string;
  role: RoleTab;
  name: string;
  nim?: string;
  email: string;
  labName: string;
}

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}

export default function AslabMembersScreen() {
  // Tampilan: sumber data yang sama dengan halaman Lab & Detail Lab (session-context)
  const { labs, labMembers, users } = useSessionContext();
  // Aksi pemindahan, penempatan, dan ubah role (semua aslab boleh mengelola semua lab)
  const {
    labs: aslabLabs,
    courses,
    rooms,
    transferMember,
    assignMember,
    updateUserRole,
  } = useAslab();

  const listRef = useRef<FlatList<MemberRow>>(null);
  const [roleTab, setRoleTab] = useState<RoleTab>('praktikan');
  const [query, setQuery] = useState('');
  const [labFilter, setLabFilter] = useState<string>('all');
  const [labFilterOpen, setLabFilterOpen] = useState(false);

  // Form pemindahan
  const [moveUserId, setMoveUserId] = useState('');
  const [moveFromLabId, setMoveFromLabId] = useState('');
  const [moveToLabId, setMoveToLabId] = useState('');
  const [moving, setMoving] = useState(false);

  // Form penempatan anggota ke lab & ubah role Praktikan/Asprak
  const [manageMode, setManageMode] = useState<'assign' | 'role'>('assign');
  const [manageUserId, setManageUserId] = useState('');
  const [assignLabId, setAssignLabId] = useState('');
  const [targetRole, setTargetRole] = useState<RoleTab>('asprak');
  const [managing, setManaging] = useState(false);

  const labMap = useMemo(() => new Map(labs.map((l) => [l.id, l])), [labs]);
  const userMap = useMemo(() => new Map(users.map((u) => [u.id, u])), [users]);

  // Identitas kelas: "Nama Praktikum - A1" + "Gedung · Ruangan" (nama kelas saja ambigu antarpraktikum)
  const classInfo = useMemo(() => {
    const courseMap = new Map(courses.map((c) => [c.id, c]));
    const roomsById = new Map(rooms.map((r) => [r.id, r]));
    return new Map(
      aslabLabs.map((lab) => {
        const courseName = lab.courseId ? courseMap.get(lab.courseId)?.name : undefined;
        const label =
          courseName && !lab.name.startsWith(courseName) ? `${courseName} - ${lab.name}` : lab.name;
        const place = formatLabPlace(lab, roomsById);
        return [lab.id, { label, place: place === '-' ? undefined : place }];
      })
    );
  }, [aslabLabs, courses, rooms]);

  const classLabel = useCallback(
    (labId: string) => classInfo.get(labId)?.label ?? labMap.get(labId)?.name ?? labId,
    [classInfo, labMap]
  );

  const classOption = useCallback(
    (labId: string): SelectOption => ({
      value: labId,
      label: classLabel(labId),
      subLabel: classInfo.get(labId)?.place,
    }),
    [classInfo, classLabel]
  );

  // Semua keanggotaan aktif (satu baris per anggota per lab)
  const allRows = useMemo<MemberRow[]>(
    () =>
      labMembers
        .filter((m) => m.isActive !== false)
        .map((m) => {
          const user = userMap.get(m.userId);
          return {
            id: m.id,
            userId: m.userId,
            labId: m.labId,
            role: m.role,
            name: user?.name ?? m.userId,
            nim: user?.nim,
            email: user?.email ?? '-',
            labName: classLabel(m.labId),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    [labMembers, userMap, classLabel]
  );

  const roleCounts = useMemo(
    () => ({
      praktikan: allRows.filter((r) => r.role === 'praktikan').length,
      asprak: allRows.filter((r) => r.role === 'asprak').length,
    }),
    [allRows]
  );

  const visibleRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRows.filter((r) => {
      if (r.role !== roleTab) return false;
      if (labFilter !== 'all' && r.labId !== labFilter) return false;
      if (!q) return true;
      return [r.name, r.nim, r.email].some((f) => (f ?? '').toLowerCase().includes(q));
    });
  }, [allRows, roleTab, labFilter, query]);

  // ================= OPSI FORM PEMINDAHAN =================
  const memberOptions = useMemo<SelectOption[]>(() => {
    const seen = new Map<string, SelectOption>();
    for (const r of allRows) {
      if (r.role !== roleTab || seen.has(r.userId)) continue;
      seen.set(r.userId, {
        value: r.userId,
        label: r.nim ? `${r.name} (${r.nim})` : r.name,
        subLabel: r.email,
      });
    }
    return [...seen.values()];
  }, [allRows, roleTab]);

  const memberLabIds = useMemo(
    () => new Set(allRows.filter((r) => r.userId === moveUserId).map((r) => r.labId)),
    [allRows, moveUserId]
  );

  const fromLabOptions = useMemo<SelectOption[]>(
    () => [...memberLabIds].map(classOption),
    [memberLabIds, classOption]
  );

  // Kelas tujuan: semua kelas aktif, selain kelas yang sudah diikuti anggota
  const toLabOptions = useMemo<SelectOption[]>(
    () =>
      aslabLabs
        .filter((l) => l.isActive !== false && !memberLabIds.has(l.id))
        .map((l) => classOption(l.id))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [aslabLabs, memberLabIds, classOption]
  );

  const canMove = Boolean(moveUserId && moveFromLabId && moveToLabId && !moving);

  const manageableUsers = useMemo(
    () =>
      users
        .filter((u) => u.role === 'praktikan' || u.role === 'asprak')
        .sort((a, b) => a.name.localeCompare(b.name)),
    [users]
  );

  const manageUserOptions = useMemo<SelectOption[]>(
    () =>
      manageableUsers.map((u) => ({
        value: u.id,
        label: u.nim ? `${u.name} (${u.nim})` : u.name,
        subLabel: `${u.role === 'asprak' ? 'Asprak' : 'Praktikan'} · ${u.email}`,
      })),
    [manageableUsers]
  );

  const selectedManageUser = manageUserId ? userMap.get(manageUserId) : undefined;
  const selectedManageUserActiveLabs = useMemo(
    () => new Set(allRows.filter((r) => r.userId === manageUserId).map((r) => r.labId)),
    [allRows, manageUserId]
  );

  const assignLabOptions = useMemo<SelectOption[]>(
    () =>
      aslabLabs
        .filter((l) => l.isActive !== false && !selectedManageUserActiveLabs.has(l.id))
        .map((l) => classOption(l.id))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [aslabLabs, selectedManageUserActiveLabs, classOption]
  );

  const canAssign = Boolean(
    manageMode === 'assign' &&
      selectedManageUser &&
      (selectedManageUser.role === 'praktikan' || selectedManageUser.role === 'asprak') &&
      assignLabId &&
      !managing
  );

  const canChangeRole = Boolean(
    manageMode === 'role' &&
      selectedManageUser &&
      selectedManageUser.role !== targetRole &&
      !managing
  );

  const handleSelectManageUser = (userId: string) => {
    setManageUserId(userId);
    setAssignLabId('');
    const picked = userMap.get(userId);
    if (picked?.role === 'praktikan') {
      setTargetRole('asprak');
    } else if (picked?.role === 'asprak') {
      setTargetRole('praktikan');
    }
  };

  const handleAssignToLab = async () => {
    if (!canAssign || !selectedManageUser) return;
    const memberRole = selectedManageUser.role === 'asprak' ? 'asprak' : 'praktikan';
    const labName = classLabel(assignLabId);
    setManaging(true);
    try {
      await assignMember(assignLabId, selectedManageUser.id, memberRole);
      notify(
        'Penempatan Berhasil',
        `${selectedManageUser.name} (${memberRole === 'asprak' ? 'Asprak' : 'Praktikan'}) berhasil ditempatkan ke ${labName}.`
      );
      setAssignLabId('');
    } catch (err) {
      notify('Gagal Menempatkan', err instanceof Error ? err.message : String(err));
    } finally {
      setManaging(false);
    }
  };

  const handleUpdateRole = async () => {
    if (!canChangeRole || !selectedManageUser) return;
    setManaging(true);
    try {
      await updateUserRole(selectedManageUser.id, targetRole);
      notify(
        'Role Diperbarui',
        `Role ${selectedManageUser.name} berhasil diubah menjadi ${targetRole === 'asprak' ? 'Asprak' : 'Praktikan'}.`
      );
      setManageUserId('');
    } catch (err) {
      notify('Gagal Mengubah Role', err instanceof Error ? err.message : String(err));
    } finally {
      setManaging(false);
    }
  };

  const selectMemberForMove = (row: MemberRow) => {
    setMoveUserId(row.userId);
    setMoveFromLabId(row.labId);
    setMoveToLabId('');
    // Gulir ke form pemindahan di atas daftar
    requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }));
  };

  const handleChangeMember = (userId: string) => {
    setMoveUserId(userId);
    const firstLab = allRows.find((r) => r.userId === userId)?.labId ?? '';
    setMoveFromLabId(firstLab);
    setMoveToLabId('');
  };

  const handleMove = async () => {
    if (!canMove) return;
    const userName = userMap.get(moveUserId)?.name ?? moveUserId;
    const toLabName = classLabel(moveToLabId);
    setMoving(true);
    try {
      await transferMember({
        fromLabId: moveFromLabId,
        toLabId: moveToLabId,
        userId: moveUserId,
        role: roleTab,
      });
      notify(
        'Pemindahan Berhasil',
        `${userName} berhasil dipindahkan ke ${toLabName}. Jadwal praktikum tidak ikut berpindah.`
      );
      setMoveUserId('');
      setMoveFromLabId('');
      setMoveToLabId('');
    } catch (err) {
      notify('Gagal Memindahkan', err instanceof Error ? err.message : String(err));
    } finally {
      setMoving(false);
    }
  };

  const switchRole = (role: RoleTab) => {
    setRoleTab(role);
    setMoveUserId('');
    setMoveFromLabId('');
    setMoveToLabId('');
  };

  const roleLabel = roleTab === 'praktikan' ? 'Praktikan' : 'Asprak';
  const labFilterOptions = useMemo(
    () => [
      { id: 'all', name: 'Semua Kelas' },
      ...labs
        .map((l) => ({ id: l.id, name: classLabel(l.id) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    ],
    [labs, classLabel]
  );

  // ================= RENDER =================
  const transferCard = (
    <View style={styles.transferCard}>
      <View style={styles.transferHeader}>
        <View style={styles.transferIcon}>
          <Ionicons name="swap-horizontal" size={22} color={COLOR_MAROON} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.transferTitle}>Pemindahan Anggota</Text>
          <Text style={styles.transferSub}>Pindahkan anggota ke kelas lain.</Text>
        </View>
      </View>

      <View style={styles.fieldList}>
        <AslabSelectField
          icon="person-outline"
          label="Anggota"
          value={moveUserId}
          placeholder={`Pilih ${roleLabel.toLowerCase()}`}
          options={memberOptions}
          onChange={handleChangeMember}
          searchable
        />
        <AslabSelectField
          icon="flask-outline"
          label="Kelas Saat Ini"
          value={moveFromLabId}
          placeholder="Pilih kelas asal"
          options={fromLabOptions}
          onChange={(v) => {
            setMoveFromLabId(v);
            setMoveToLabId('');
          }}
          disabled={!moveUserId}
        />
        <AslabSelectField
          icon="flask-outline"
          label="Kelas Tujuan"
          value={moveToLabId}
          placeholder={toLabOptions.length > 0 ? 'Pilih kelas tujuan' : 'Tidak ada kelas tujuan'}
          options={toLabOptions}
          onChange={setMoveToLabId}
          disabled={!moveUserId || toLabOptions.length === 0}
        />
      </View>

      {aslabLabs.length === 0 ? (
        <Text style={styles.transferNote}>
          Belum ada kelas terdaftar, sehingga belum ada kelas tujuan yang tersedia.
        </Text>
      ) : null}

      <TouchableOpacity
        style={[styles.moveBtn, !canMove && styles.moveBtnDisabled]}
        onPress={() => void handleMove()}
        disabled={!canMove}
        activeOpacity={0.85}
      >
        {moving ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            <Ionicons name="swap-horizontal" size={20} color="#FFFFFF" />
            <Text style={styles.moveBtnText}>Pindahkan Anggota</Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );

  const manageCard = (
    <View style={styles.transferCard}>
      <View style={styles.transferHeader}>
        <View style={styles.transferIcon}>
          <Ionicons
            name={manageMode === 'assign' ? 'person-add-outline' : 'shield-checkmark-outline'}
            size={22}
            color={COLOR_MAROON}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.transferTitle}>Penempatan & Ubah Role</Text>
          <Text style={styles.transferSub}>
            Tempatkan anggota ke kelas atau ubah role Praktikan/Asprak.
          </Text>
        </View>
      </View>

      <View style={[styles.segment, { marginTop: s(12) }]}>
        {(['assign', 'role'] as const).map((mode) => {
          const active = manageMode === mode;
          return (
            <TouchableOpacity
              key={mode}
              style={[styles.segmentItem, active && styles.segmentItemActive]}
              onPress={() => setManageMode(mode)}
              activeOpacity={0.85}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {mode === 'assign' ? 'Tempatkan ke Kelas' : 'Ubah Role'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.fieldList}>
        <AslabSelectField
          icon="person-outline"
          label="Pengguna"
          value={manageUserId}
          placeholder="Pilih Praktikan atau Asprak"
          options={manageUserOptions}
          onChange={handleSelectManageUser}
          searchable
        />
        {manageMode === 'assign' ? (
          <AslabSelectField
            icon="flask-outline"
            label="Kelas Tujuan"
            value={assignLabId}
            placeholder={assignLabOptions.length > 0 ? 'Pilih kelas tujuan' : 'Tidak ada kelas tersedia'}
            options={assignLabOptions}
            onChange={setAssignLabId}
            disabled={!manageUserId || assignLabOptions.length === 0}
          />
        ) : (
          <AslabSelectField
            icon="swap-vertical-outline"
            label="Role Baru"
            value={targetRole}
            placeholder="Pilih role baru"
            options={[
              { value: 'praktikan', label: 'Praktikan' },
              { value: 'asprak', label: 'Asprak' },
            ]}
            onChange={(v) => setTargetRole(v === 'asprak' ? 'asprak' : 'praktikan')}
            disabled={!manageUserId}
          />
        )}
      </View>

      {manageMode === 'role' && selectedManageUserActiveLabs.size > 0 ? (
        <Text style={styles.transferNote}>
          Mengubah role akan menonaktifkan keanggotaan lab aktif pengguna pada role sebelumnya.
        </Text>
      ) : null}

      <TouchableOpacity
        style={[
          styles.moveBtn,
          !(manageMode === 'assign' ? canAssign : canChangeRole) && styles.moveBtnDisabled,
        ]}
        onPress={() => void (manageMode === 'assign' ? handleAssignToLab() : handleUpdateRole())}
        disabled={!(manageMode === 'assign' ? canAssign : canChangeRole)}
        activeOpacity={0.85}
      >
        {managing ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <>
            <Ionicons
              name={manageMode === 'assign' ? 'person-add' : 'checkmark-circle-outline'}
              size={20}
              color="#FFFFFF"
            />
            <Text style={styles.moveBtnText}>
              {manageMode === 'assign' ? 'Tempatkan ke Kelas' : 'Simpan Perubahan Role'}
            </Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );

  const listHeader = (
    <View style={styles.headerBlock}>
      <View style={styles.segment}>
        {(['praktikan', 'asprak'] as RoleTab[]).map((role) => {
          const active = roleTab === role;
          return (
            <TouchableOpacity
              key={role}
              style={[styles.segmentItem, active && styles.segmentItemActive]}
              onPress={() => switchRole(role)}
              activeOpacity={0.85}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {role === 'praktikan' ? 'Praktikan' : 'Asprak'} ({roleCounts[role]})
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Kartu pemindahan berada di atas daftar anggota */}
      {transferCard}
      {manageCard}

      <View style={styles.searchRow}>
        <View style={[styles.searchBox, { flex: 1 }]}>
          <Ionicons name="search-outline" size={18} color={COLOR_TEXT_MUTED} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Cari nama, NIM, atau email..."
            placeholderTextColor="#94A3B8"
            returnKeyType="search"
          />
          {query ? (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close-circle" size={18} color="#94A3B8" />
            </TouchableOpacity>
          ) : null}
        </View>
        <TouchableOpacity
          style={[styles.filterBtn, labFilter !== 'all' && styles.filterBtnActive]}
          onPress={() => setLabFilterOpen(true)}
          activeOpacity={0.8}
          accessibilityLabel="Filter laboratorium"
        >
          <Ionicons
            name="filter-outline"
            size={20}
            color={labFilter !== 'all' ? '#FFFFFF' : COLOR_TEXT_DARK}
          />
        </TouchableOpacity>
      </View>

      {labFilter !== 'all' ? (
        <View style={styles.activeFilterRow}>
          <Ionicons name="flask-outline" size={14} color={COLOR_MAROON} />
          <Text style={styles.activeFilterText} numberOfLines={1}>
            {labFilter === 'all' ? 'Semua Kelas' : classLabel(labFilter)}
          </Text>
          <TouchableOpacity onPress={() => setLabFilter('all')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="close" size={16} color={COLOR_MAROON} />
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <AslabHeader variant="page" title="Pengelolaan Anggota" />

      <FlatList
        ref={listRef}
        data={visibleRows}
        keyExtractor={(row) => row.id}
        ListHeaderComponent={listHeader}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Ionicons name="people-outline" size={40} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>Tidak ada {roleLabel.toLowerCase()}</Text>
            <Text style={styles.emptySub}>
              {query || labFilter !== 'all'
                ? 'Tidak ada anggota yang cocok dengan pencarian atau filter.'
                : `Belum ada ${roleLabel.toLowerCase()} yang terdaftar di laboratorium.`}
            </Text>
          </View>
        }
        renderItem={({ item, index }) => {
          const isFirst = index === 0;
          const isLast = index === visibleRows.length - 1;
          const isSelected = item.userId === moveUserId && item.labId === moveFromLabId;
          return (
            <TouchableOpacity
              style={[
                styles.memberRow,
                isFirst && styles.memberRowFirst,
                isLast && styles.memberRowLast,
                !isLast && styles.memberRowDivider,
                isSelected && styles.memberRowSelected,
              ]}
              onPress={() => selectMemberForMove(item)}
              activeOpacity={0.75}
            >
              <View style={styles.avatar}>
                <Ionicons name="person" size={18} color={COLOR_MAROON} />
              </View>
              <View style={styles.memberInfo}>
                <Text style={styles.memberName} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.memberNim} numberOfLines={1}>
                  {item.nim ? `NIM ${item.nim}` : item.email}
                </Text>
                <View style={styles.memberLabRow}>
                  <Ionicons name="flask-outline" size={13} color={COLOR_MAROON} />
                  <Text style={styles.memberLab} numberOfLines={1}>
                    {item.labName}
                  </Text>
                </View>
              </View>
              <View style={styles.roleBadge}>
                <Text style={styles.roleBadgeText}>{item.role === 'praktikan' ? 'Praktikan' : 'Asprak'}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLOR_TEXT_DARK} />
            </TouchableOpacity>
          );
        }}
      />

      {/* ================= MODAL FILTER LAB ================= */}
      <Modal
        visible={labFilterOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLabFilterOpen(false)}
      >
        <Pressable style={styles.modalOverlay} onPress={() => setLabFilterOpen(false)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Filter Kelas</Text>
              <TouchableOpacity
                onPress={() => setLabFilterOpen(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={20} color={COLOR_TEXT_MUTED} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={labFilterOptions}
              keyExtractor={(o) => o.id}
              style={{ maxHeight: s(380) }}
              renderItem={({ item }) => {
                const active = labFilter === item.id;
                return (
                  <TouchableOpacity
                    style={[styles.optionItem, active && styles.optionItemActive]}
                    onPress={() => {
                      setLabFilter(item.id);
                      setLabFilterOpen(false);
                    }}
                  >
                    <Text style={[styles.optionText, active && styles.optionTextActive]}>{item.name}</Text>
                    {active ? <Ionicons name="checkmark" size={18} color={COLOR_MAROON} /> : null}
                  </TouchableOpacity>
                );
              }}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: COLOR_BG,
  },
  listContent: {
    paddingHorizontal: s(16),
    paddingBottom: s(24),
  },
  headerBlock: {
    paddingTop: s(14),
    paddingBottom: s(12),
    gap: s(12),
  },

  /* Segment Praktikan / Asprak */
  segment: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    borderRadius: s(999),
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    padding: s(4),
  },
  segmentItem: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: s(9),
    borderRadius: s(999),
  },
  segmentItemActive: {
    backgroundColor: COLOR_MAROON,
  },
  segmentText: {
    fontSize: s(13),
    fontWeight: '600',
    color: COLOR_TEXT_DARK,
  },
  segmentTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },

  /* Pencarian & filter */
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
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
    paddingVertical: s(2),
  },
  searchInput: {
    flex: 1,
    fontSize: s(13),
    color: COLOR_TEXT_DARK,
    paddingVertical: s(9),
  },
  filterBtn: {
    width: s(46),
    height: s(46),
    borderRadius: s(14),
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: COLOR_BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBtnActive: {
    backgroundColor: COLOR_MAROON,
    borderColor: COLOR_MAROON,
  },
  activeFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: s(6),
    paddingHorizontal: s(10),
    paddingVertical: s(5),
    borderRadius: s(12),
    backgroundColor: '#FDF2F4',
    maxWidth: '100%',
  },
  activeFilterText: {
    fontSize: s(12),
    fontWeight: '600',
    color: COLOR_MAROON,
    flexShrink: 1,
  },

  /* Baris anggota (satu kartu bergaris pemisah) */
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(12),
    paddingVertical: s(12),
    paddingHorizontal: s(14),
    backgroundColor: '#FFFFFF',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: COLOR_CARD_BORDER,
  },
  memberRowFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: s(16),
    borderTopRightRadius: s(16),
  },
  memberRowLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: s(16),
    borderBottomRightRadius: s(16),
  },
  memberRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  memberRowSelected: {
    backgroundColor: '#FFF7F8',
  },
  avatar: {
    alignSelf: 'flex-start',
    width: s(40),
    height: s(40),
    borderRadius: s(20),
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  memberInfo: {
    flex: 1,
    gap: s(2),
  },
  memberName: {
    fontSize: s(14),
    fontWeight: '800',
    color: COLOR_TEXT_DARK,
  },
  memberNim: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
  },
  memberLabRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(5),
    marginTop: s(2),
  },
  memberLab: {
    fontSize: s(12),
    color: COLOR_TEXT_DARK,
    flexShrink: 1,
  },
  roleBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: s(10),
    paddingVertical: s(3),
    borderRadius: s(10),
    backgroundColor: '#FDE8EC',
  },
  roleBadgeText: {
    fontSize: s(11),
    fontWeight: '700',
    color: COLOR_MAROON,
  },

  /* Kartu pemindahan anggota */
  transferCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: s(18),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
    padding: s(14),
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  transferHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: s(10),
  },
  transferIcon: {
    width: s(40),
    height: s(40),
    borderRadius: s(12),
    backgroundColor: '#FDF2F4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  transferTitle: {
    fontSize: s(15),
    fontWeight: '800',
    color: COLOR_MAROON,
  },
  transferSub: {
    fontSize: s(12),
    color: COLOR_TEXT_MUTED,
    marginTop: s(1),
  },
  fieldList: {
    marginTop: s(12),
    gap: s(8),
  },
  transferNote: {
    fontSize: s(11.5),
    color: '#B45309',
    marginTop: s(10),
    lineHeight: s(16),
  },
  moveBtn: {
    marginTop: s(14),
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: s(8),
    backgroundColor: COLOR_MAROON,
    borderRadius: s(14),
    paddingVertical: s(14),
    minHeight: s(50),
  },
  moveBtnDisabled: {
    opacity: 0.5,
  },
  moveBtnText: {
    fontSize: s(15),
    fontWeight: '700',
    color: '#FFFFFF',
  },

  /* Empty state */
  emptyBox: {
    alignItems: 'center',
    paddingVertical: s(32),
    paddingHorizontal: s(24),
    gap: s(6),
    backgroundColor: '#FFFFFF',
    borderRadius: s(16),
    borderWidth: 1,
    borderColor: COLOR_CARD_BORDER,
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

  /* Modal pilihan */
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
