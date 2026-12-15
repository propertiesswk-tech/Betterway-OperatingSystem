import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Alert, Share } from 'react-native';

import { Button, Card, Chip, Field, Row, success, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { shareTextAsPdf } from '@/lib/files';
import { space, useTheme } from '@/lib/theme';
import { KeyboardScroll } from '@/components/keyboard-scroll';

// Same 8 target languages as the web OS glossary (word-studio route MORTGAGE_GLOSSARY).
const LANGS = [
  ['ar', 'Arabic'],
  ['hi', 'Hindi'],
  ['ur', 'Urdu'],
  ['ru', 'Russian'],
  ['fr', 'French'],
  ['zh', 'Chinese'],
  ['tl', 'Tagalog'],
  ['ml', 'Malayalam'],
] as const;

export default function Translator() {
  const t = useTheme();
  const [lang, setLang] = useState<string>('ar');
  const [text, setText] = useState('');
  const [out, setOut] = useState('');
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      const r = await api<{ translated: string }>('/utilities/word-studio', { body: { kind: 'translate', targetLang: lang, text } });
      setOut(r.translated);
      success();
    } catch (e) {
      Alert.alert('Translation failed', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardScroll style={{ flex: 1, backgroundColor: t.bg }} contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 60 }} keyboardShouldPersistTaps="handled">
      <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
        {LANGS.map(([code, label]) => (
          <Chip key={code} label={label} selected={lang === code} onPress={() => setLang(code)} />
        ))}
      </Row>
      <Field label="Text" value={text} onChangeText={setText} multiline maxLength={20000} placeholder="e.g. Your pre-approval is valid for 60 days. Valuation is booked for Tuesday." />
      <Button title="Translate" icon="globe" loading={busy} disabled={!text.trim()} onPress={run} />
      {out ? (
        <Card style={{ gap: space.md }}>
          <Txt selectable style={lang === 'ar' || lang === 'ur' ? { writingDirection: 'rtl', textAlign: 'right' } : undefined}>
            {out}
          </Txt>
          <Row style={{ gap: space.sm }}>
            <Button small kind="secondary" title="Copy" style={{ flex: 1 }} onPress={() => void Clipboard.setStringAsync(out).then(success)} />
            <Button small kind="secondary" title="Share" style={{ flex: 1 }} onPress={() => void Share.share({ message: out })} />
            <Button small kind="secondary" title="PDF" style={{ flex: 1 }} onPress={() => void shareTextAsPdf('Translation', out, lang === 'ar' || lang === 'ur')} />
          </Row>
        </Card>
      ) : null}
      <Txt variant="caption" tone="faint">
        This locks key mortgage terms (pre-approval, down payment, title deed, valuation, zero broker fee) to Betterway&apos;s approved translations. It does not translate whole sentences.
      </Txt>
    </KeyboardScroll>
  );
}
