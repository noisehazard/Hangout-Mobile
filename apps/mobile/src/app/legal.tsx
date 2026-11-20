import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { Fragment, ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LEGAL, type LegalSection } from '@hangout/shared/legal';
import { Colors, Spacing } from '@/theme';

function H({ children }: { children: ReactNode }) {
  return <Text style={styles.h}>{children}</Text>;
}
function P({ children }: { children: ReactNode }) {
  return <Text style={styles.p}>{children}</Text>;
}

function Sections({ sections }: { sections: LegalSection[] }) {
  return (
    <>
      {sections.map((section, i) => (
        <Fragment key={i}>
          {section.heading ? <H>{section.heading}</H> : null}
          {section.paragraphs.map((text, j) => (
            <P key={j}>{text}</P>
          ))}
        </Fragment>
      ))}
    </>
  );
}

export default function LegalScreen() {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + Spacing.lg }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <Pressable style={styles.back} onPress={() => router.back()}>
        <Ionicons name="chevron-back" size={26} color={Colors.text} />
      </Pressable>

      <Text style={styles.title}>Privacy Policy</Text>
      <Sections sections={LEGAL.privacy} />

      <Text style={[styles.title, { marginTop: Spacing.xl }]}>Terms of Service</Text>
      <Sections sections={LEGAL.terms} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.lg, paddingBottom: Spacing.xl, backgroundColor: Colors.bg },
  back: { width: 40, height: 40, alignItems: 'flex-start', justifyContent: 'center' },
  title: { fontSize: 24, fontWeight: '800', color: Colors.text, marginBottom: Spacing.sm },
  h: { fontSize: 16, fontWeight: '700', color: Colors.text, marginTop: Spacing.md },
  p: { fontSize: 14, color: Colors.textMuted, lineHeight: 21, marginTop: Spacing.xs },
});
