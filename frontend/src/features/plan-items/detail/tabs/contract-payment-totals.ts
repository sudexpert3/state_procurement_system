import type { Contract } from "@/shared/api/schema";

export function getContractPaymentTotals(contract: Contract) {
  const totalCents = Math.round(Number(contract.total_cost) * 100);
  const paidCents = contract.payments.reduce((sum, payment) => {
    const amount = Math.round(Number(payment.amount) * 100);
    return sum + (payment.kind_detail?.is_refund ? -amount : amount);
  }, 0);

  return { totalCents, paidCents, balanceCents: totalCents - paidCents };
}
