/**
 * NoteEditor — thin wrapper isolating react-native-enriched-markdown's 0.x
 * API (research.md R5 risk mitigation). Screens depend on THIS interface;
 * library API churn is absorbed here.
 *
 * The native input emits Markdown directly (Principle II: what the user
 * edits IS the file content). Includes a formatting toolbar for the inline
 * styles the 0.7.x instance API exposes (bold/italic/underline/strike);
 * block formats (headings, bullets) are typed as markdown (`# `, `- `) and
 * render live — dedicated buttons can come when the library adds toggles.
 */
import { MaterialIcons } from '@expo/vector-icons';
import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import {
  EnrichedMarkdownTextInput,
  type EnrichedMarkdownTextInputInstance,
  type StyleState,
} from 'react-native-enriched-markdown';

import { useAppTheme } from '@/theme/provider';

export interface NoteEditorHandle {
  focus: () => void;
  blur: () => void;
  /** Replace the whole document (e.g. after loading a note). */
  setMarkdown: (markdown: string) => void;
  /** Current document as Markdown (what gets written to the vault file). */
  getMarkdown: () => Promise<string>;
}

export interface NoteEditorProps {
  /** Initial Markdown; later external changes go through setMarkdown. */
  initialMarkdown?: string;
  onChangeMarkdown?: (markdown: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  editable?: boolean;
}

type ToolKey = 'bold' | 'italic' | 'underline' | 'strikethrough';

const TOOLS: { key: ToolKey; icon: keyof typeof MaterialIcons.glyphMap }[] = [
  { key: 'bold', icon: 'format-bold' },
  { key: 'italic', icon: 'format-italic' },
  { key: 'underline', icon: 'format-underlined' },
  { key: 'strikethrough', icon: 'format-strikethrough' },
];

export const NoteEditor = forwardRef<NoteEditorHandle, NoteEditorProps>(function NoteEditor(
  { initialMarkdown = '', onChangeMarkdown, placeholder, autoFocus = false, editable = true },
  ref
) {
  const { tokens } = useAppTheme();
  const input = useRef<EnrichedMarkdownTextInputInstance | null>(null);
  const [styleState, setStyleState] = useState<StyleState | null>(null);

  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    blur: () => input.current?.blur(),
    setMarkdown: (markdown) => input.current?.setValue(markdown),
    getMarkdown: async () => (await input.current?.getMarkdown()) ?? '',
  }));

  const toggle = (key: ToolKey) => {
    const instance = input.current;
    if (!instance) return;
    if (key === 'bold') instance.toggleBold();
    else if (key === 'italic') instance.toggleItalic();
    else if (key === 'underline') instance.toggleUnderline();
    else instance.toggleStrikethrough();
  };

  return (
    <View style={styles.wrapper}>
      <EnrichedMarkdownTextInput
        ref={input}
        defaultValue={initialMarkdown}
        onChangeMarkdown={onChangeMarkdown}
        onChangeState={setStyleState}
        placeholder={placeholder}
        placeholderTextColor={tokens.textSecondary}
        autoFocus={autoFocus}
        editable={editable}
        multiline
        scrollEnabled
        cursorColor={tokens.accentText}
        selectionColor={tokens.accent}
        style={{ ...styles.input, color: tokens.textPrimary }}
        markdownStyle={{
          strong: { color: tokens.textPrimary },
          em: { color: tokens.textPrimary },
          link: { color: tokens.accentText },
        }}
      />
      {editable && (
        <View style={[styles.toolbar, { backgroundColor: tokens.surface }]}>
          {TOOLS.map(({ key, icon }) => {
            const active = styleState?.[key]?.isActive ?? false;
            return (
              <TouchableOpacity
                key={key}
                accessibilityRole="button"
                accessibilityLabel={key}
                accessibilityState={{ selected: active }}
                onPress={() => toggle(key)}
                style={[styles.tool, active && { backgroundColor: tokens.accent }]}>
                <MaterialIcons
                  name={icon}
                  size={22}
                  color={active ? tokens.onAccent : tokens.textPrimary}
                />
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  wrapper: { flex: 1 },
  // No fixed lineHeight: the native editor sizes headings/paragraphs itself;
  // forcing one squashes multi-size content (user-reported spacing bug).
  input: { flex: 1, fontSize: 16, paddingHorizontal: 16, paddingVertical: 12 },
  toolbar: {
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  tool: {
    borderRadius: 8,
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
