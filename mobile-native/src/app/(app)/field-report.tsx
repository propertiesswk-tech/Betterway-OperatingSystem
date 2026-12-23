import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'expo-image';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';

import { Button, Chip, Field, Row, success, Txt, warn } from '@/components/ui';
import { askPermission } from '@/lib/ask-permission';
import { api } from '@/lib/api';
import { radius, space, useTheme } from '@/lib/theme';
import { KeyboardScroll } from '@/components/keyboard-scroll';

// Mirrors MORTGAGE_FIELD_MEETING_TYPES / _MET_ROLES / _DEAL_CATEGORIES in the web OS (src/lib/workspace/domain.ts).
const TYPES = ['Client Consultation', 'Bank RM & FOL Signing', 'Valuation Inspection', 'Developer SOA & NOC', 'DLD Trustee Transfer'];
const ROLES = ['Borrower / Applicant', 'Co-Borrower / Spouse', 'Bank RM / Credit Officer', 'Bank Valuer', 'Developer NOC Officer', 'DLD Trustee Officer', 'RERA Introducer / Referrer', 'Other'];
const DEALS = ['Ready Home Purchase', 'Off-Plan Handover Finance', 'Buyout & Refinance', 'Equity Release', 'Non-Resident Mortgage', 'Commercial & SME Finance'];
const OUTCOMES = ['Follow-Up Pending', 'Closed', 'Not Closed'];
const MAX_PHOTOS = 6; // server keeps 6, each data URL under 750 KB

function Picker({ label, options, value, onChange }: { label: string; options: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ gap: space.sm }}>
      <Txt variant="label" tone="muted">
        {label}
      </Txt>
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {options.map((o) => (
          <Chip key={o} label={o} selected={value === o} onPress={() => onChange(o)} />
        ))}
      </Row>
    </View>
  );
}

export default function FieldReport() {
  const t = useTheme();
  const [permission, requestPermission] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [camOpen, setCamOpen] = useState(false);
  const [reportType, setReportType] = useState(TYPES[0]);
  const [metRole, setMetRole] = useState(ROLES[0]);
  const [deal, setDeal] = useState(DEALS[0]);
  const [outcome, setOutcome] = useState(OUTCOMES[0]);
  const [f, setF] = useState({ community: '', buildingOrProject: '', unitNo: '', metPersonName: '', metPersonPhone: '', forensicNotes: '', notClosedReason: '' });
  const [photos, setPhotos] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const snap = async () => {
    try {
      const pic = await cam.current?.takePictureAsync({ quality: 0.8 });
      if (!pic) return;
      const ref = await ImageManipulator.manipulate(pic.uri).resize({ width: 1024 }).renderAsync();
      const out = await ref.saveAsync({ compress: 0.55, format: SaveFormat.JPEG, base64: true });
      if (out.base64) {
        setPhotos((p) => {
          const next = [...p, `data:image/jpeg;base64,${out.base64}`].slice(0, MAX_PHOTOS);
          if (next.length >= MAX_PHOTOS) setCamOpen(false);
          return next;
        });
      }
    } catch (e) {
      warn();
      Alert.alert('Camera error', (e as Error).message);
    }
  };

  const submit = async () => {
    if (!f.buildingOrProject.trim() && !f.community.trim()) {
      warn();
      return Alert.alert('Where was the meeting?', 'Add the building, project or community.');
    }
    if (outcome === 'Not Closed' && !f.notClosedReason.trim()) {
      warn();
      return Alert.alert('Reason needed', 'Say why the deal did not close.');
    }
    setBusy(true);
    try {
      let gps: Record<string, number> = {};
      const perm = await askPermission(() => Location.requestForegroundPermissionsAsync());
      if (perm.granted) {
        const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        gps = { gpsLat: p.coords.latitude, gpsLng: p.coords.longitude, gpsAccuracyM: Math.round(p.coords.accuracy ?? 15) };
      }
      await api('/field-reports', {
        body: {
          reportType,
          metPersonRole: metRole,
          dealCategory: deal,
          outcome,
          ...f,
          ...gps,
          photos: photos.map((dataUrl, i) => ({ name: `evidence-${i + 1}.jpg`, caption: `${reportType} evidence ${i + 1}`, dataUrl })),
        },
      });
      success();
      router.back();
    } catch (e) {
      warn();
      Alert.alert('Could not submit report', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Picker label="Meeting type" options={TYPES} value={reportType} onChange={setReportType} />
      <Picker label="Deal" options={DEALS} value={deal} onChange={setDeal} />
      <Field label="Building or project" value={f.buildingOrProject} onChangeText={set('buildingOrProject')} maxLength={300} />
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 160 }}>
          <Field label="Community" value={f.community} onChangeText={set('community')} maxLength={300} />
        </View>
        <View style={{ width: 110 }}>
          <Field label="Unit" value={f.unitNo} onChangeText={set('unitNo')} maxLength={60} />
        </View>
      </Row>
      <Picker label="Met with" options={ROLES} value={metRole} onChange={setMetRole} />
      <Row style={{ gap: space.md, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Field label="Name" value={f.metPersonName} onChangeText={set('metPersonName')} maxLength={300} />
        </View>
        <View style={{ flex: 1, minWidth: 140 }}>
          <Field label="Phone" value={f.metPersonPhone} onChangeText={set('metPersonPhone')} keyboardType="phone-pad" maxLength={40} />
        </View>
      </Row>
      <Picker label="Outcome" options={OUTCOMES} value={outcome} onChange={setOutcome} />
      {outcome === 'Not Closed' ? <Field label="Why not closed" value={f.notClosedReason} onChangeText={set('notClosedReason')} multiline maxLength={1000} /> : null}
      <Field label="Notes" value={f.forensicNotes} onChangeText={set('forensicNotes')} multiline maxLength={4000} />

      <View style={{ gap: space.sm }}>
        <Txt variant="label" tone="muted">
          Evidence photos · {photos.length}/{MAX_PHOTOS}
        </Txt>
        {camOpen && permission?.granted ? (
          <View style={styles.cam}>
            <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" />
            <Pressable onPress={snap} accessibilityLabel="Take evidence photo" style={styles.shutter} />
          </View>
        ) : null}
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          {photos.map((p, i) => (
            <Pressable key={i} onLongPress={() => setPhotos((all) => all.filter((_, j) => j !== i))} accessibilityLabel={`Photo ${i + 1}, long-press to remove`}>
              <Image source={p} style={{ width: 64, height: 64, borderRadius: 8 }} />
            </Pressable>
          ))}
        </Row>
        {photos.length < MAX_PHOTOS ? (
          <Button
            small
            kind="secondary"
            icon="plus"
            title={camOpen ? 'Close camera' : 'Add photo'}
            onPress={async () => {
              if (!permission?.granted && !(await requestPermission()).granted) return;
              setCamOpen((o) => !o);
            }}
          />
        ) : null}
      </View>

      <Button title="Submit GPS-pinned report" icon="pin" loading={busy} onPress={submit} />
      <Txt variant="caption" tone="faint">
        Your current location is attached. Owners verify reports on the Command screen.
      </Txt>
    </KeyboardScroll>
  );
}

const styles = StyleSheet.create({
  cam: { height: 300, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#000', alignItems: 'center', justifyContent: 'flex-end' },
  shutter: { width: 64, height: 64, borderRadius: 32, borderWidth: 4, borderColor: '#fff', backgroundColor: 'rgba(255,255,255,0.35)', marginBottom: space.lg },
});
