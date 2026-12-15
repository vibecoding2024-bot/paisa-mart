/** productType of a ₹500 referral bonus in the customer payout list. */
export const REFERRAL_BONUS_PRODUCT_TYPE = 'referral-bonus';

/**
 * Home and Earnings count product payouts only. Referral bonuses are shown only in "My eligible payouts".
 * Module-level and pure so React Query's `select` keeps a stable reference and tests can import it.
 */
export function withoutReferralBonuses<T extends { productType: string }>(payouts: T[]): T[] {
  return payouts.filter(p => p.productType !== REFERRAL_BONUS_PRODUCT_TYPE);
}
