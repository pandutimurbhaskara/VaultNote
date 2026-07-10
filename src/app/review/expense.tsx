import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { currencyDecimals, formatAmount, toMajorUnits, toMinorUnits } from '@/lib/money';
import * as ExpenseService from '@/services/expense-service';
import { useProposalStore } from '@/stores/proposal';
import { useAppTheme } from '@/theme/provider';
import type { PastelKey } from '@/theme/tokens';
import type { Category } from '@/types';

const LOW_CONFIDENCE = 0.6;

interface EditableItem {
  description: string;
  quantity: string;
  amount: string;
}

/**
 * Expense proposal review gate (FR-011/FR-026, Principle III): the ONLY path
 * from an AI expense proposal to storage. Approve → commitProposal (single
 * transaction); Decline → nothing persisted (an already-confirmed note stays).
 * Line-item editing is extended in T039 for the receipt flow.
 */
export default function ExpenseReviewScreen() {
  const { tokens } = useAppTheme();
  const { t } = useTranslation();
  const proposal = useProposalStore((store) => store.expense);
  const linkedNoteId = useProposalStore((store) => store.linkedNoteId);

  const [categories, setCategories] = useState<Category[]>([]);
  const [merchant, setMerchant] = useState(proposal?.merchant ?? '');
  const [amountText, setAmountText] = useState(
    proposal?.total !== null && proposal !== null
      ? String(toMajorUnits(proposal.total, proposal.currency))
      : ''
  );
  const [items, setItems] = useState<EditableItem[]>(() =>
    (proposal?.items ?? []).map((item) => ({
      description: item.description,
      quantity: String(item.quantity),
      amount: proposal ? String(toMajorUnits(item.amount, proposal.currency)) : '',
    }))
  );
  const [date, setDate] = useState(proposal?.spentAt ?? '');
  const [categoryId, setCategoryId] = useState(
    proposal?.suggestedCategoryId ?? ExpenseService.OTHER_CATEGORY_ID
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    ExpenseService.categories().then(setCategories).catch(() => setCategories([]));
  }, []);

  if (!proposal) {
    router.back();
    return null;
  }

  const decline = () => {
    // The confirmed note (if any) stays; the proposal is discarded.
    useProposalStore.getState().reset();
    router.dismissAll();
  };

  const approve = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const major = Number(amountText.replace(',', '.'));
      if (!Number.isFinite(major) || major <= 0) {
        throw new Error(t('review.amount'));
      }
      const parsedItems = items
        .filter((item) => item.description.trim())
        .map((item) => ({
          description: item.description.trim(),
          quantity: Number(item.quantity.replace(',', '.')) || 1,
          amount: toMinorUnits(Number(item.amount.replace(',', '.')) || 0, proposal.currency),
        }));
      await ExpenseService.commitProposal({
        expense: {
          categoryId,
          merchant: merchant.trim() || null,
          total: toMinorUnits(major, proposal.currency),
          currency: proposal.currency,
          spentAt: /^\d{4}-\d{2}-\d{2}$/.test(date)
            ? date
            : new Date().toISOString().slice(0, 10),
          source: proposal.sourceKind,
          items: parsedItems.length ? parsedItems : undefined,
        },
        existingNoteId: linkedNoteId ?? undefined,
      });
      useProposalStore.getState().reset();
      router.dismissAll();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setSaving(false);
    }
  };

  const decimals = currencyDecimals(proposal.currency);

  const updateItem = (index: number, field: keyof EditableItem, value: string) => {
    setItems(items.map((item, i) => (i === index ? { ...item, [field]: value } : item)));
  };

  // Live Σ(items) vs total check (data-model.md: user resolves mismatches
  // here, before commitProposal enforces the invariant).
  const itemsTotalMinor = items
    .filter((item) => item.description.trim())
    .reduce(
      (sum, item) =>
        sum +
        Math.round(
          toMinorUnits(Number(item.amount.replace(',', '.')) || 0, proposal.currency) *
            (Number(item.quantity.replace(',', '.')) || 1)
        ),
      0
    );
  const enteredTotalMinor = toMinorUnits(Number(amountText.replace(',', '.')) || 0, proposal.currency);
  const itemsMismatch =
    itemsTotalMinor > 0 && enteredTotalMinor > 0 && itemsTotalMinor !== enteredTotalMinor
      ? itemsTotalMinor
      : null;

  return (
    <ScrollView
      style={{ backgroundColor: tokens.background }}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled">
      <Text style={[styles.hint, { color: tokens.textSecondary }]}>{t('review.expenseHint')}</Text>

      {proposal.confidence < LOW_CONFIDENCE && (
        <View style={[styles.banner, { backgroundColor: tokens.categoryColors.peach.fill }]}>
          <Text style={{ color: '#8F5E12' }}>{t('review.lowConfidence')}</Text>
        </View>
      )}

      <Field label={t('review.merchant')} tokens={tokens}>
        <TextInput
          value={merchant}
          onChangeText={setMerchant}
          placeholder="—"
          placeholderTextColor={tokens.textSecondary}
          style={[styles.input, { backgroundColor: tokens.surface, color: tokens.textPrimary }]}
        />
      </Field>

      <Field label={`${t('review.amount')} (${proposal.currency})`} tokens={tokens}>
        <TextInput
          value={amountText}
          onChangeText={setAmountText}
          keyboardType={decimals > 0 ? 'decimal-pad' : 'number-pad'}
          style={[styles.input, { backgroundColor: tokens.surface, color: tokens.textPrimary }]}
        />
      </Field>

      <Field label={t('review.date')} tokens={tokens}>
        <TextInput
          value={date}
          onChangeText={setDate}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={tokens.textSecondary}
          style={[styles.input, { backgroundColor: tokens.surface, color: tokens.textPrimary }]}
        />
      </Field>

      <Field label={t('review.category')} tokens={tokens}>
        <View style={styles.categoryRow}>
          {categories.map((category) => {
            const active = category.id === categoryId;
            const color = tokens.categoryColors[category.colorKey as PastelKey] ??
              tokens.categoryColors.peach;
            return (
              <TouchableOpacity
                key={category.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setCategoryId(category.id)}
                style={[
                  styles.categoryChip,
                  { backgroundColor: active ? color.fill : tokens.surface },
                ]}>
                <Text style={{ color: active ? '#3A3444' : color.text, fontSize: 13 }}>
                  {category.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </Field>

      <Field label={t('review.items')} tokens={tokens}>
        <View style={[styles.items, { backgroundColor: tokens.surface }]}>
          {items.map((item, index) => (
            <View key={index} style={styles.itemRow}>
              <TextInput
                value={item.description}
                onChangeText={(value) => updateItem(index, 'description', value)}
                placeholder={t('review.itemDescription')}
                placeholderTextColor={tokens.textSecondary}
                style={[styles.itemInput, styles.itemDescription, { color: tokens.textPrimary }]}
              />
              <TextInput
                value={item.quantity}
                onChangeText={(value) => updateItem(index, 'quantity', value)}
                keyboardType="decimal-pad"
                placeholder="1"
                placeholderTextColor={tokens.textSecondary}
                style={[styles.itemInput, styles.itemQuantity, { color: tokens.textPrimary }]}
              />
              <TextInput
                value={item.amount}
                onChangeText={(value) => updateItem(index, 'amount', value)}
                keyboardType={decimals > 0 ? 'decimal-pad' : 'number-pad'}
                placeholder="0"
                placeholderTextColor={tokens.textSecondary}
                style={[styles.itemInput, styles.itemAmount, { color: tokens.textPrimary }]}
              />
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={`${t('common.delete')} ${item.description}`}
                onPress={() => setItems(items.filter((_, i) => i !== index))}
                hitSlop={8}>
                <Text style={{ color: tokens.categoryColors.rose.text, fontSize: 18 }}>×</Text>
              </TouchableOpacity>
            </View>
          ))}
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => setItems([...items, { description: '', quantity: '1', amount: '' }])}
            style={styles.addItem}>
            <Text style={{ color: tokens.accentText, fontWeight: '500' }}>
              + {t('review.addItem')}
            </Text>
          </TouchableOpacity>
        </View>
      </Field>

      {itemsMismatch !== null && (
        <TouchableOpacity
          accessibilityRole="button"
          onPress={() => setAmountText(String(toMajorUnits(itemsMismatch, proposal.currency)))}
          style={[styles.banner, { backgroundColor: tokens.categoryColors.peach.fill }]}>
          <Text style={{ color: '#8F5E12' }}>
            {t('review.totalMismatch')}{' '}
            {t('review.useItemsTotal', {
              total: formatAmount(itemsMismatch, proposal.currency, 'id-ID'),
            })}
          </Text>
        </TouchableOpacity>
      )}

      <View style={[styles.source, { backgroundColor: tokens.surfaceAlt }]}>
        <Text style={{ color: tokens.textSecondary, fontSize: 12 }} numberOfLines={4}>
          {proposal.sourceText}
        </Text>
      </View>

      {error && <Text style={{ color: tokens.categoryColors.rose.text }}>{error}</Text>}

      <View style={styles.actions}>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={decline}
          disabled={saving}
          style={[styles.button, { backgroundColor: tokens.surfaceAlt }]}>
          <Text style={{ color: tokens.textPrimary, fontWeight: '600' }}>
            {t('common.decline')}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={approve}
          disabled={saving || !amountText}
          style={[styles.button, styles.approve, { backgroundColor: tokens.accent }]}>
          <Text style={{ color: tokens.onAccent, fontWeight: '600' }}>
            {saving ? t('common.loading') : t('common.approve')}
          </Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

type Tokens = ReturnType<typeof useAppTheme>['tokens'];

function Field({
  label,
  tokens,
  children,
}: {
  label: string;
  tokens: Tokens;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: tokens.textSecondary }]}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 14 },
  hint: { fontSize: 13, lineHeight: 18 },
  banner: { borderRadius: 10, padding: 12 },
  field: { gap: 6 },
  label: { fontSize: 12, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.4 },
  input: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  categoryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  categoryChip: { borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
  items: { borderRadius: 10, padding: 12, gap: 8 },
  itemRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  itemInput: { paddingVertical: 6, paddingHorizontal: 4, fontSize: 14 },
  itemDescription: { flex: 1 },
  itemQuantity: { width: 42, textAlign: 'center' },
  itemAmount: { width: 90, textAlign: 'right' },
  addItem: { paddingTop: 4 },
  source: { borderRadius: 10, padding: 12 },
  actions: { flexDirection: 'row', gap: 12, marginTop: 4 },
  button: { flex: 1, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  approve: { flex: 2 },
});
