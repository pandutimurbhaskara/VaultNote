/**
 * Runs the vault reconciler on app launch and whenever the app returns to
 * the foreground (T021), publishing externally deleted notes to the notes
 * store for user acknowledgment.
 */
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useNotesStore } from '@/stores/notes';

import { reconcile } from './reconciler';

export function useVaultReconciler(): void {
  const running = useRef(false);

  useEffect(() => {
    async function run() {
      if (running.current) return;
      running.current = true;
      try {
        const report = await reconcile();
        if (report.externallyDeleted.length > 0) {
          useNotesStore.getState().setExternallyDeleted(report.externallyDeleted);
        }
      } catch (error) {
        // Reconciliation is self-healing on the next run; never crash the app.
        console.warn('vault reconcile failed', error);
      } finally {
        running.current = false;
      }
    }

    void run();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void run();
    });
    return () => subscription.remove();
  }, []);
}
