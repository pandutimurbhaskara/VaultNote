import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/placeholder-screen';

export default function ExpensesScreen() {
  const { t } = useTranslation();
  return <PlaceholderScreen title={t('expenses.emptyTitle')} body={t('expenses.emptyBody')} />;
}
