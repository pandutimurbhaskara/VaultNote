import { useTranslation } from 'react-i18next';

import { PlaceholderScreen } from '@/components/placeholder-screen';

export default function CaptureScreen() {
  const { t } = useTranslation();
  return <PlaceholderScreen title={t('tabs.capture')} body={t('capture.modelRequiredBody')} />;
}
