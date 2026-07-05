/**
 * NoteEditor — thin wrapper isolating react-native-enriched-markdown's 0.x
 * API (research.md R5 risk mitigation). Screens depend on THIS interface;
 * library API churn is absorbed here.
 *
 * The native input emits Markdown directly (Principle II: what the user
 * edits IS the file content).
 */
import { forwardRef, useImperativeHandle, useRef } from 'react';
import { StyleSheet } from 'react-native';
import {
  EnrichedMarkdownTextInput,
  type EnrichedMarkdownTextInputInstance,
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

export const NoteEditor = forwardRef<NoteEditorHandle, NoteEditorProps>(function NoteEditor(
  { initialMarkdown = '', onChangeMarkdown, placeholder, autoFocus = false, editable = true },
  ref
) {
  const { tokens } = useAppTheme();
  const input = useRef<EnrichedMarkdownTextInputInstance | null>(null);

  useImperativeHandle(ref, () => ({
    focus: () => input.current?.focus(),
    blur: () => input.current?.blur(),
    setMarkdown: (markdown) => input.current?.setValue(markdown),
    getMarkdown: async () => (await input.current?.getMarkdown()) ?? '',
  }));

  return (
    <EnrichedMarkdownTextInput
      ref={input}
      defaultValue={initialMarkdown}
      onChangeMarkdown={onChangeMarkdown}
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
  );
});

const styles = StyleSheet.create({
  input: { flex: 1, fontSize: 16, lineHeight: 24, padding: 16 },
});
