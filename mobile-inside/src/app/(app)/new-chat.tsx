import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { SirenFilterPills } from '@/components/siren-ui';
import { Avatar, Empty, ErrorNote, Header, Loading, tap } from '@/components/ui';
import { apiPost, errorText } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { font, space, useTheme } from '@/lib/theme';
import type { ChatThread, DirectoryContact } from '@/lib/types';
import { useApi } from '@/lib/use-api';

type Mode = 'dm' | 'group' | 'add_external';
type Scope = 'all' | 'internal' | 'external';

export default function NewChat() {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const { boot } = useAuth();
  const myId = boot?.user.id ?? 0;
  const isExternalUser = Boolean(boot?.isExternal || boot?.user.party_id);

  const dir = useApi<{
    ok?: boolean;
    internal: DirectoryContact[];
    external: DirectoryContact[];
    members: DirectoryContact[];
  }>('/api/chat/directory');

  const [mode, setMode] = useState<Mode>('dm');
  const [scope, setScope] = useState<Scope>('all');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);

  // Group creation state
  const [groupTitle, setGroupTitle] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [pickedIds, setPickedIds] = useState<number[]>([]);

  // External collaborator onboarding state
  const [extName, setExtName] = useState('');
  const [extCompany, setExtCompany] = useState('');
  const [extRole, setExtRole] = useState('External RERA Partner');
  const [extEmail, setExtEmail] = useState('');
  const [extPhone, setExtPhone] = useState('');
  const [extPassword, setExtPassword] = useState('');

  const allContacts = useMemo(() => {
    const list = dir.data?.members ?? [];
    return list.filter((c) => Number(c.userId ?? c.id) !== Number(myId));
  }, [dir.data, myId]);

  const filteredContacts = useMemo(() => {
    const s = q.trim().toLowerCase();
    return allContacts.filter((c) => {
      if (scope === 'internal' && c.isExternal) return false;
      if (scope === 'external' && !c.isExternal) return false;
      if (!s) return true;
      return `${c.name} ${c.designation ?? ''} ${c.companyName ?? ''} ${c.email} ${c.phone ?? ''}`
        .toLowerCase()
        .includes(s);
    });
  }, [allContacts, scope, q]);

  const openDirect = async (c: DirectoryContact) => {
    if (busy) return;
    setBusy(true);
    tap();
    try {
      const targetId = c.userId ?? c.id;
      const r = await apiPost<{ ok: boolean; thread: ChatThread }>('/api/chat/threads', {
        title: c.name,
        kind: 'dm',
        memberIds: [targetId],
        ...(c.partnerAgencyId ? { partnerAgencyId: c.partnerAgencyId } : {}),
      });
      router.replace({
        pathname: '/chat/[id]',
        params: { id: String(r.thread.id), title: r.thread.display_title || c.name },
      });
    } catch (e) {
      Alert.alert('Could not open chat', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const toggleGroupMember = (c: DirectoryContact) => {
    tap();
    const id = Number(c.userId ?? c.id);
    setPickedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const createGroup = async () => {
    if (!groupTitle.trim()) {
      Alert.alert('Group name needed', 'Enter a group subject (e.g. Marina Villa Deal Room).');
      return;
    }
    if (pickedIds.length === 0) {
      Alert.alert('Add participants', 'Select at least one internal or external participant.');
      return;
    }
    setBusy(true);
    tap();
    try {
      const r = await apiPost<{ ok: boolean; thread: ChatThread }>('/api/chat/threads', {
        title: groupTitle.trim(),
        description: groupDesc.trim(),
        kind: 'group',
        memberIds: pickedIds,
      });
      router.replace({
        pathname: '/chat/[id]',
        params: { id: String(r.thread.id), title: r.thread.title },
      });
    } catch (e) {
      Alert.alert('Could not create group', errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const inviteExternalAndOpen = async () => {
    if (!extName.trim() || !extEmail.trim()) {
      Alert.alert('Details needed', 'Enter the external partner or bank RM name and email.');
      return;
    }
    if (extPassword.trim() && extPassword.trim().length < 10) {
      Alert.alert('Password length', 'Optional login password must be at least 10 characters.');
      return;
    }
    setBusy(true);
    tap();
    try {
      const created = await apiPost<{ ok: boolean; contact: DirectoryContact }>(
        '/api/chat/external-contact',
        {
          name: extName.trim(),
          companyName: extCompany.trim() || extName.trim(),
          roleLabel: extRole.trim() || 'External Partner',
          email: extEmail.trim(),
          phone: extPhone.trim() || undefined,
          enableLogin: Boolean(extPassword.trim()),
          password: extPassword.trim() || undefined,
        },
      );
      await dir.reload();
      await openDirect(created.contact);
    } catch (e) {
      Alert.alert('Could not add external staff', errorText(e));
      setBusy(false);
    }
  };

  const modePills = useMemo(() => {
    const base: { value: Mode; label: string }[] = [{ value: 'dm', label: '1:1 Direct Chat' }];
    if (!isExternalUser) {
      base.push({ value: 'group', label: 'New Group' });
      base.push({ value: 'add_external', label: '+ External Staff' });
    }
    return base;
  }, [isExternalUser]);

  return (
    <View style={{ flex: 1, backgroundColor: t.bg }}>
      <Header
        title={
          mode === 'group'
            ? 'New Group Chat'
            : mode === 'add_external'
              ? 'Add External Staff / RM'
              : 'New Chat'
        }
        subtitle={`${dir.data?.internal?.length ?? 0} internal · ${dir.data?.external?.length ?? 0} external`}
        onBack={() => router.back()}
      />

      <View style={{ paddingTop: 10 }}>
        <SirenFilterPills<Mode> options={modePills} value={mode} onChange={setMode} />
      </View>

      {mode === 'add_external' ? (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            padding: space.lg,
            paddingBottom: Math.max(insets.bottom, space.xl) + 30,
            gap: 12,
          }}
          keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>EXTERNAL PARTNER / BANK RM BRIDGE</Text>
            <Text style={styles.helperText}>
              Add an External RERA Partner Broker, Bank Relationship Manager, Valuer, or Developer NOC contact so internal staff can chat with them in 1:1 or Deal Group rooms. External seats only see threads they are invited to.
            </Text>

            <Text style={styles.fieldLabel}>Full Name *</Text>
            <TextInput
              value={extName}
              onChangeText={setExtName}
              placeholder="e.g. Tariq Al Suwaidi"
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Company / Bank / Brokerage *</Text>
            <TextInput
              value={extCompany}
              onChangeText={setExtCompany}
              placeholder="e.g. Emirates NBD Eligibility & Bank Offers / Marina Realty"
              placeholderTextColor="#94A3B8"
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Role Classification</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {['External RERA Partner', 'Bank RM', 'Valuation Panel', 'Developer NOC Desk'].map((r) => (
                <Pressable
                  key={r}
                  onPress={() => setExtRole(r)}
                  style={[
                    styles.roleChip,
                    extRole === r && { backgroundColor: '#0E6954', borderColor: '#0E6954' },
                  ]}>
                  <Text style={[styles.roleChipText, extRole === r && { color: '#FFFFFF' }]}>{r}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.fieldLabel}>Work Email *</Text>
            <TextInput
              value={extEmail}
              onChangeText={setExtEmail}
              placeholder="partner@company.ae"
              placeholderTextColor="#94A3B8"
              keyboardType="email-address"
              autoCapitalize="none"
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Mobile / WhatsApp Number</Text>
            <TextInput
              value={extPhone}
              onChangeText={setExtPhone}
              placeholder="+971 50 000 0000"
              placeholderTextColor="#94A3B8"
              keyboardType="phone-pad"
              style={styles.input}
            />

            <Text style={styles.fieldLabel}>Inside App Login Password (Optional, min 10 chars)</Text>
            <TextInput
              value={extPassword}
              onChangeText={setExtPassword}
              placeholder="Set password to grant partner Inside login"
              placeholderTextColor="#94A3B8"
              secureTextEntry
              style={styles.input}
            />

            <Pressable
              disabled={busy}
              onPress={() => void inviteExternalAndOpen()}
              style={({ pressed }) => [
                styles.primaryBtn,
                (busy || pressed) && { opacity: 0.8 },
              ]}>
              <Icon name="chat" size={18} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>
                {busy ? 'Creating External Seat…' : 'Save & Start WhatsApp Chat'}
              </Text>
            </Pressable>
          </View>
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>
          <View style={{ paddingHorizontal: 18, paddingTop: 10, gap: 10 }}>
            {mode === 'group' ? (
              <View style={styles.card}>
                <TextInput
                  value={groupTitle}
                  onChangeText={setGroupTitle}
                  placeholder="Group subject (e.g. Dubai Hills Villa · Internal + Bank RM)"
                  placeholderTextColor="#94A3B8"
                  style={styles.input}
                />
                <TextInput
                  value={groupDesc}
                  onChangeText={setGroupDesc}
                  placeholder="Optional group description or BW-REF…"
                  placeholderTextColor="#94A3B8"
                  style={[styles.input, { marginTop: 8 }]}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10 }}>
                  <Text style={styles.helperText}>{pickedIds.length} participant(s) selected</Text>
                  <Pressable
                    disabled={busy || pickedIds.length === 0}
                    onPress={() => void createGroup()}
                    style={[
                      styles.smallCreateBtn,
                      (busy || pickedIds.length === 0) && { opacity: 0.45 },
                    ]}>
                    <Text style={styles.smallCreateBtnText}>
                      {busy ? 'Creating…' : 'Create Group ✓'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}

            <View style={styles.searchBox}>
              <Icon name="search" size={18} color="#64748B" />
              <TextInput
                value={q}
                onChangeText={setQ}
                placeholder="Search internal staff, external partners, bank RMs…"
                placeholderTextColor="#94A3B8"
                style={styles.searchInput}
              />
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(
                [
                  ['all', `All (${allContacts.length})`],
                  ['internal', `Internal (${allContacts.filter((x) => !x.isExternal).length})`],
                  ['external', `External (${allContacts.filter((x) => x.isExternal).length})`],
                ] as const
              ).map(([key, label]) => (
                <Pressable
                  key={key}
                  onPress={() => setScope(key)}
                  style={[
                    styles.roleChip,
                    scope === key && { backgroundColor: '#0E6954', borderColor: '#0E6954' },
                  ]}>
                  <Text style={[styles.roleChipText, scope === key && { color: '#FFFFFF' }]}>
                    {label}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>

          {dir.loading && !dir.data ? (
            <Loading />
          ) : dir.error && !dir.data ? (
            <ErrorNote text={dir.error} onRetry={() => void dir.reload()} />
          ) : (
            <FlatList
              data={filteredContacts}
              keyExtractor={(c) => `${c.isExternal ? 'ext' : 'int'}-${c.id}`}
              contentContainerStyle={{ padding: 16, gap: 8, paddingBottom: 80 }}
              ListEmptyComponent={
                <Empty
                  icon="team"
                  title={scope === 'external' ? 'No external contacts yet' : 'No contacts match'}
                  body={
                    scope === 'external' && !isExternalUser
                      ? 'Tap "+ External Staff" above to add an External RERA Partner or Bank RM.'
                      : undefined
                  }
                />
              }
              renderItem={({ item }) => {
                const targetId = Number(item.userId ?? item.id);
                const selected = pickedIds.includes(targetId);
                return (
                  <Pressable
                    onPress={() =>
                      mode === 'group' ? toggleGroupMember(item) : void openDirect(item)
                    }
                    style={({ pressed }) => [
                      styles.contactRow,
                      selected && { borderColor: '#0E6954', backgroundColor: '#EDF7F4' },
                      pressed && { opacity: 0.85 },
                    ]}>
                    <Avatar
                      name={item.name}
                      userId={item.isExternal ? null : item.userId}
                      size={46}
                      online={item.online}
                      tone={item.isExternal ? '#8A6B1F' : '#0E6954'}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text numberOfLines={1} style={styles.contactName}>
                          {item.name}
                        </Text>
                        <View
                          style={[
                            styles.badge,
                            item.isExternal ? styles.badgeExt : styles.badgeInt,
                          ]}>
                          <Text
                            style={[
                              styles.badgeText,
                              { color: item.isExternal ? '#8A6B1F' : '#0E6954' },
                            ]}>
                            {item.isExternal ? 'EXTERNAL' : 'INTERNAL'}
                          </Text>
                        </View>
                      </View>
                      <Text numberOfLines={1} style={styles.contactSub}>
                        {item.designation || 'Advisor'}
                        {item.companyName && item.isExternal ? ` · ${item.companyName}` : ''}
                      </Text>
                    </View>
                    {mode === 'group' ? (
                      <Icon
                        name={selected ? 'checkCircle' : 'circle'}
                        size={22}
                        color={selected ? '#0E6954' : '#CBD5E1'}
                      />
                    ) : (
                      <Icon name="chat" size={19} color="#0E6954" />
                    )}
                  </Pressable>
                );
              }}
            />
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: '#E5ECE9',
  },
  sectionLabel: {
    fontFamily: font.bold,
    fontSize: 11,
    color: '#0E6954',
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  helperText: {
    fontFamily: font.regular,
    fontSize: 13,
    lineHeight: 19,
    color: '#526071',
  },
  fieldLabel: {
    fontFamily: font.semibold,
    fontSize: 13,
    color: '#070E1A',
    marginTop: 10,
    marginBottom: 4,
  },
  input: {
    minHeight: 44,
    borderRadius: 14,
    backgroundColor: '#F5F7F6',
    borderWidth: 1,
    borderColor: '#DCE5E1',
    paddingHorizontal: 14,
    fontFamily: font.regular,
    fontSize: 14,
    color: '#070E1A',
  },
  roleChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCE5E1',
  },
  roleChipText: {
    fontFamily: font.semibold,
    fontSize: 12,
    color: '#334155',
  },
  primaryBtn: {
    marginTop: 16,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#0E6954',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    fontFamily: font.bold,
    fontSize: 15,
    color: '#FFFFFF',
  },
  smallCreateBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#0E6954',
  },
  smallCreateBtnText: {
    fontFamily: font.bold,
    fontSize: 13,
    color: '#FFFFFF',
  },
  searchBox: {
    height: 46,
    borderRadius: 16,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#DCE5E1',
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontFamily: font.regular,
    fontSize: 14,
    color: '#070E1A',
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 18,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E6ECE9',
  },
  contactName: {
    fontFamily: font.bold,
    fontSize: 15,
    color: '#070E1A',
    flexShrink: 1,
  },
  contactSub: {
    fontFamily: font.regular,
    fontSize: 13,
    color: '#64748B',
    marginTop: 2,
  },
  badge: {
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 6,
    borderWidth: 1,
  },
  badgeInt: {
    backgroundColor: '#E3F2EE',
    borderColor: '#A7F3D0',
  },
  badgeExt: {
    backgroundColor: '#FAF3E1',
    borderColor: '#E8D08C',
  },
  badgeText: {
    fontFamily: font.bold,
    fontSize: 9.5,
    letterSpacing: 0.4,
  },
});
