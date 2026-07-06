/**
 * Prompt construction for structured expense extraction (T028).
 *
 * Locale rules live HERE, not in code: Indonesian amounts use `.` as the
 * thousands separator ("45.000" = forty-five thousand) and spoken shorthand
 * ("45 ribu", "1,5 juta"); the model normalizes them into plain major-unit
 * numbers per the schema.
 */
import { getStructuredOutputPrompt, type Message } from 'react-native-executorch';

import { expenseExtractionSchema, type ExtractionContext } from './schemas';

export function buildExpenseExtractionMessages(
  sourceText: string,
  context: ExtractionContext
): Message[] {
  const categoryNames = context.categories.map((category) => category.name).join(', ');
  const localeRules =
    context.currency === 'IDR'
      ? [
          '- Indonesian amounts: "45.000" or "45rb"/"45 ribu" mean 45000; "1,5 juta" means 1500000.',
          '- Never treat "." as a decimal separator for IDR.',
        ]
      : [
          `- Amounts use ${context.locale} conventions; output plain numbers (e.g. "12.50" -> 12.5).`,
        ];

  const system = [
    context.sourceKind === 'voice'
      ? 'You extract spending information from a voice-note transcript.'
      : 'You extract spending information from OCR text of a printed receipt.',
    `Today is ${context.today}. The user's currency is ${context.currency}.`,
    'Rules:',
    `- If the text contains no actual spending event, set "is_expense" to false.`,
    `- "total" and item "amount" values are plain numbers in ${context.currency} major units.`,
    ...localeRules,
    '- Resolve relative dates ("yesterday", "kemarin") against today; use null when no date is mentioned.',
    `- "category" must be exactly one of: ${categoryNames} — or null when unsure.`,
    '- List line items only when they are explicitly present.',
    '- Set "confidence" between 0 and 1 reflecting how sure you are overall.',
    '',
    getStructuredOutputPrompt(expenseExtractionSchema),
  ].join('\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: sourceText },
  ];
}
