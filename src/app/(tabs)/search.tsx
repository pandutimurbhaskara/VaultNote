import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/placeholder-screen';

export default function SearchScreen() {
  const { t } = useTranslation();
  return <PlaceholderScreen title={t('tabs.search')} body={t('search.noResultsHint')} />;
}
