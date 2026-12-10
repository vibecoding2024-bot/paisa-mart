import { useLocalSearchParams } from 'expo-router';
import ServiceUnavailable from '@/components/ServiceUnavailable';
import { BillPayFlow } from '@/components/payments/BillPayFlow';
import { useGoBack } from '@/components/payments/ui';
import { getBbpsCategory } from '@/lib/bbps-service';

export default function BbpsCategoryScreen() {
  const { category } = useLocalSearchParams<{ category: string }>();
  const goBack = useGoBack('/bbps');
  const selected = getBbpsCategory(category);
  if (!selected) {
    return <ServiceUnavailable title="Bill payment" message="This bill type is not available. Go back and choose a service from BBPS Services." />;
  }
  // key: a different category always starts a fresh journey.
  return <BillPayFlow key={selected.id} category={selected} onExit={goBack} onDone={goBack} />;
}
