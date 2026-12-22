import { useState } from 'react';
import { Alert, FlatList, ScrollView, View } from 'react-native';

import { Badge, Button, Card, Chip, EmptyState, ErrorBanner, Field, Row, success, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { shareTextAsPdf } from '@/lib/files';
import { timeAgo } from '@/lib/format';
import { space, useTheme } from '@/lib/theme';
import { useApi } from '@/lib/use-api';

interface Doc {
  id: string;
  doc_code: string;
  title: string;
  template_category: string;
  locale: string;
  body_text: string;
  seal_status: string;
  created_at: string;
}
interface Template {
  id: string;
  code: string;
  title: string;
  category: string;
  locale: string;
  body_template: string;
}

/** Letter studio: drafts sync with the web Word & Letter Studio; any letter exports as a branded PDF. */
export default function Letters() {
  const t = useTheme();
  const { data, error, reload, mutate } = useApi<{ docs: Doc[]; templates: Template[] }>('/utilities/word-studio', { areas: ['files'] });
  const [composing, setComposing] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [locale, setLocale] = useState<'en' | 'ar'>('en');
  const [busy, setBusy] = useState(false);

  const applyTemplate = (tpl: Template) => {
    setTitle(tpl.title);
    setBody(tpl.body_template);
    setLocale(tpl.locale === 'ar' ? 'ar' : 'en');
    setComposing(true);
  };

  const save = async () => {
    setBusy(true);
    try {
      const r = await api<{ doc: Doc }>('/utilities/word-studio', { body: { title: title.trim(), bodyText: body.trim(), locale } });
      mutate((prev) => prev && { ...prev, docs: [r.doc, ...prev.docs] });
      success();
      setComposing(false);
      setTitle('');
      setBody('');
    } catch (e) {
      Alert.alert('Could not save', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (composing) {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: t.bg }}
        contentContainerStyle={{ padding: space.xl, gap: space.lg, paddingBottom: 80 }}
        keyboardShouldPersistTaps="handled">
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          <Chip label="English" selected={locale === 'en'} onPress={() => setLocale('en')} />
          <Chip label="Arabic" selected={locale === 'ar'} onPress={() => setLocale('ar')} />
        </Row>
        <Field label="Title" value={title} onChangeText={setTitle} maxLength={200} />
        <Field label="Letter" value={body} onChangeText={setBody} multiline maxLength={40000} style={{ minHeight: 220 }} />
        <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
          <Button title="Cancel" kind="secondary" style={{ flexGrow: 1, minWidth: 96 }} onPress={() => setComposing(false)} />
          <Button title="PDF" kind="secondary" style={{ flexGrow: 1, minWidth: 96 }} disabled={!body.trim()} onPress={() => void shareTextAsPdf(title || 'Letter', body, locale === 'ar')} />
          <Button title="Save" style={{ flexGrow: 1.3, minWidth: 112 }} loading={busy} disabled={!title.trim() || !body.trim()} onPress={save} />
        </Row>
        <Txt variant="caption" tone="faint">
          Saved letters go to owners for the corporate seal, like on the web studio.
        </Txt>
      </ScrollView>
    );
  }

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: t.bg }}
      data={data?.docs ?? []}
      keyExtractor={(d) => d.id}
      contentContainerStyle={{ padding: space.xl, gap: space.sm, paddingBottom: 60 }}
      ListHeaderComponent={
        <View style={{ gap: space.md, marginBottom: space.md }}>
          {error ? <ErrorBanner message={error.message} onRetry={reload} /> : null}
          <Button title="New letter" icon="plus" onPress={() => setComposing(true)} />
          {data?.templates.length ? (
            <>
              <Txt variant="label" tone="muted">
                Start from a template
              </Txt>
              <Row style={{ gap: space.sm, flexWrap: 'wrap' }}>
                {data.templates.slice(0, 12).map((tpl) => (
                  <Chip key={tpl.id} label={tpl.title} onPress={() => applyTemplate(tpl)} />
                ))}
              </Row>
            </>
          ) : null}
          <Txt variant="label" tone="muted" style={{ marginTop: space.sm }}>
            My letters
          </Txt>
        </View>
      }
      ListEmptyComponent={data ? <EmptyState icon="doc" title="No letters yet" /> : undefined}
      renderItem={({ item: d }) => (
        <Card onPress={() => void shareTextAsPdf(d.title, d.body_text, d.locale === 'ar')}>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="bodyStrong" numberOfLines={1}>
                {d.title}
              </Txt>
              <Txt variant="caption" tone="muted" numberOfLines={2}>
                {d.doc_code} · {d.template_category} · {timeAgo(d.created_at)}
              </Txt>
            </View>
            <Badge label={d.seal_status} tone={d.seal_status === 'Sealed' ? 'success' : d.seal_status === 'Rejected' ? 'danger' : 'warning'} />
          </Row>
          <Txt variant="caption" tone="primary" style={{ marginTop: space.sm }}>
            Tap to export PDF
          </Txt>
        </Card>
      )}
    />
  );
}
