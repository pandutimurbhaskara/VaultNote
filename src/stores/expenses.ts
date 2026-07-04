/** Expense/analytics state (US3/US4). ExpenseService (T030) is the writer. */
import { create } from 'zustand';

import type { AnalyticsPeriod, AnalyticsSummary, Category, Expense } from '@/types';

type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

interface ExpensesState {
  expenses: Expense[];
  categories: Category[];
  status: LoadStatus;
  period: AnalyticsPeriod | null;
  analytics: AnalyticsSummary | null;
  setExpenses: (expenses: Expense[]) => void;
  setCategories: (categories: Category[]) => void;
  setStatus: (status: LoadStatus) => void;
  setPeriod: (period: AnalyticsPeriod | null) => void;
  setAnalytics: (analytics: AnalyticsSummary | null) => void;
}

export const useExpensesStore = create<ExpensesState>((set) => ({
  expenses: [],
  categories: [],
  status: 'idle',
  period: null,
  analytics: null,
  setExpenses: (expenses) => set({ expenses, status: 'ready' }),
  setCategories: (categories) => set({ categories }),
  setStatus: (status) => set({ status }),
  setPeriod: (period) => set({ period }),
  setAnalytics: (analytics) => set({ analytics }),
}));
