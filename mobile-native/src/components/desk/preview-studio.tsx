import { useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Modal, Pressable, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Button, Card, Divider, Field, Row, Txt } from '@/components/ui';
import {
  DOCUMENT_CSS,
  documentHtml,
  documentMessage,
  editCell,
  editSection,
  liveMetrics,
  maskText,
  openDocument,
  sectionLines,
  toggleLine,
  type EditableDocument,
  type EditableSection,
} from '@/lib/desk-document';
import { shareLetterheadPdf } from '@/lib/files';
import type { DeskDocument } from '@/lib/shared/desk';
import { space, useTheme } from '@/lib/theme';

function EyeButton({ hidden, label, onPress }: { hidden: boolean; label: string; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable hitSlop={12} accessibilityRole="button" accessibilityLabel={`${hidden ? 'Show' : 'Hide'} ${label}`} onPress={onPress} style={{ padding: 6 }}>
      <Icon name={hidden ? 'eyeOff' : 'eye'} size={20} color={hidden ? t.textFaint : t.brand} />
    </Pressable>
  );
}

function SectionEditor({ doc, s, onChange }: { doc: EditableDocument; s: EditableSection; onChange: (d: EditableDocument) => void }) {
  const [editing, setEditing] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const lines = sectionLines(s);
  return (
    <Card style={{ gap: space.sm, opacity: s.hidden ? 0.55 : 1 }}>
      <Row style={{ alignItems: 'flex-start' }}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={{ flex: 1 }}>
          <Txt variant="bodyStrong">{maskText(s.title, doc)}</Txt>
          <Txt variant="caption" tone="muted">
            {s.hidden ? 'Not in the document' : `${lines.filter((l) => !l.hidden).length} of ${lines.length} lines shown`} · {open ? 'close' : 'open to edit'}
          </Txt>
        </Pressable>
        <EyeButton hidden={s.hidden} label={s.title} onPress={() => onChange(editSection(doc, s.id, { hidden: !s.hidden }))} />
      </Row>
      {open ? (
        <>
          <Field label="Section title" value={s.title} onChangeText={(title) => onChange(editSection(doc, s.id, { title }))} />
          {lines.map((l, i) => (
            <View key={i} style={{ gap: space.sm, opacity: l.hidden ? 0.5 : 1 }}>
              <Divider />
              {editing === i ? (
                <>
                  <Field label={s.type === 'bullets' ? 'Text' : 'Line'} multiline={s.type === 'bullets'} value={l.label} onChangeText={(v) => onChange(editCell(doc, s.id, i, -1, v))} />
                  {l.cells.map((c, ci) => (
                    <Field
                      key={ci}
                      testID={`doc-cell-${s.id}-${i}-${ci}`}
                      label={s.headers?.[ci + 1] ? maskText(s.headers[ci + 1]!, doc) : 'Value'}
                      value={c}
                      onChangeText={(v) => onChange(editCell(doc, s.id, i, ci, v))}
                    />
                  ))}
                  <Button small kind="secondary" title="Done" onPress={() => setEditing(null)} />
                </>
              ) : (
                <Row style={{ alignItems: 'flex-start', gap: space.sm }}>
                  <Pressable style={{ flex: 1 }} accessibilityRole="button" accessibilityLabel={`Edit ${l.label}`} testID={`doc-line-${s.id}-${i}`} onPress={() => setEditing(i)}>
                    <Txt variant="caption" style={{ fontWeight: '700' }}>
                      {maskText(l.label, doc)}
                    </Txt>
                    {l.cells.map((c, ci) => (
                      <Txt key={ci} variant="caption" tone="muted">
                        {s.headers && l.cells.length > 1 ? `${maskText(s.headers[ci + 1] ?? '', doc)}: ` : ''}
                        {maskText(c, doc)}
                      </Txt>
                    ))}
                  </Pressable>
                  <EyeButton hidden={l.hidden} label={l.label} onPress={() => onChange(toggleLine(doc, s.id, i))} />
                </Row>
              )}
            </View>
          ))}
        </>
      ) : null}
    </Card>
  );
}

/** The document before it goes to the client: edit or hide any line, then send it as a PDF or on WhatsApp. */
export function PreviewStudio({ source, onClose }: { source: DeskDocument; onClose: () => void }) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const [doc, setDoc] = useState(() => openDocument(source));
  const [busy, setBusy] = useState(false);

  const pdf = async () => {
    setBusy(true);
    try {
      await shareLetterheadPdf(maskText(doc.title, doc), documentHtml(doc), { extraCss: DOCUMENT_CSS });
    } catch (err) {
      Alert.alert('Could not make the PDF', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: t.bg, paddingTop: insets.top + space.md }}>
        <Row style={{ paddingHorizontal: space.xl, paddingBottom: space.md }}>
          <Txt variant="h2" style={{ flex: 1 }}>
            Preview and edit
          </Txt>
          <Button small kind="secondary" title="Close" onPress={onClose} />
        </Row>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: space.xl, paddingTop: 0, gap: space.md, paddingBottom: space.xl }} testID="preview-studio">
          <Txt variant="caption" tone="muted">
            Tap a line to change it. The eye leaves it out. Totals follow your changes. Changes here are for this document only.
          </Txt>
          <Card style={{ gap: space.md }}>
            <Field label="Title" value={doc.title} multiline onChangeText={(title) => setDoc({ ...doc, title })} />
            {doc.subtitle != null ? <Field label="Subtitle" value={doc.subtitle} multiline onChangeText={(subtitle) => setDoc({ ...doc, subtitle })} /> : null}
            <Field label="Summary" value={doc.executiveSummary} multiline onChangeText={(executiveSummary) => setDoc({ ...doc, executiveSummary })} />
            <Field label={doc.audience === 'staff' ? 'Note' : 'Your note to the client'} value={doc.note} multiline onChangeText={(note) => setDoc({ ...doc, note })} />
          </Card>
          <Card style={{ gap: space.sm, display: doc.metrics.length ? 'flex' : 'none' }}>
            <Row>
              <Txt variant="bodyStrong" style={{ flex: 1 }}>
                Key figures
              </Txt>
              <EyeButton hidden={!doc.showFigures} label="key figures" onPress={() => setDoc({ ...doc, showFigures: !doc.showFigures })} />
            </Row>
            {doc.showFigures
              ? liveMetrics(doc).map((m) => (
                  <Txt key={m.label} variant="caption" tone="muted">
                    {maskText(`${m.label}: ${m.value}${m.hint ? ` · ${m.hint}` : ''}`, doc)}
                  </Txt>
                ))
              : null}
          </Card>
          {doc.sections.map((s) => (
            <SectionEditor key={s.id} doc={doc} s={s} onChange={setDoc} />
          ))}
          <Card>
            <Row>
              <Txt style={{ flex: 1 }}>Signature lines</Txt>
              <Switch
                accessibilityLabel="Signature lines"
                value={!!doc.showSignatureBlock}
                onValueChange={(showSignatureBlock) => setDoc({ ...doc, showSignatureBlock })}
                trackColor={{ false: '#C9CFCC', true: '#0E6954' }}
                thumbColor="#ffffff"
              />
            </Row>
          </Card>
          <Button small kind="ghost" title="Undo all changes" onPress={() => setDoc(openDocument(source))} />
        </ScrollView>
        <Row style={{ padding: space.lg, paddingBottom: insets.bottom + space.lg, gap: space.sm, backgroundColor: t.surface }}>
          <Button title="PDF" icon="doc" loading={busy} style={{ flex: 1 }} onPress={() => void pdf()} />
          <Button title="WhatsApp" icon="chat" kind="secondary" style={{ flex: 1 }} onPress={() => void Linking.openURL(`https://wa.me/?text=${encodeURIComponent(documentMessage(doc))}`)} />
        </Row>
      </KeyboardAvoidingView>
    </Modal>
  );
}
