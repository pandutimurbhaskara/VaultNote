import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/placeholder-screen';

export default function NotesScreen() {
  const { t } = useTranslation();
  return <PlaceholderScreen title={t('notes.emptyTitle')} body={t('notes.emptyBody')} />;
}
