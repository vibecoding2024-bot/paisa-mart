import { BillPayFlow } from '@/components/payments/BillPayFlow';
import { useGoBack } from '@/components/payments/ui';
import { getBbpsCategory } from '@/lib/bbps-service';

// Same bill payment journey as BBPS Services → Credit Card Bill, paying from the wallet by default.
const CREDIT_CARD = getBbpsCategory('credit-card')!;

export default function WalletCardBillScreen() {
  const goBack = useGoBack('/wallet');
  return <BillPayFlow category={CREDIT_CARD} title="Credit Card Bill Payment" defaultMethod="wallet" onExit={goBack} onDone={goBack} />;
}
