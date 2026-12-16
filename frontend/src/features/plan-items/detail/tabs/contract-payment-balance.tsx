import { Badge } from "@/shared/components/ui/badge";
import { formatByn } from "@/shared/lib/helpers/format-money";
import { cn } from "@/shared/lib/utils";

export function ContractPaymentBalance({
  balanceCents,
  totalCents,
  className,
}: {
  balanceCents: number;
  totalCents: number;
  className?: string;
}) {
  const amount = formatByn(balanceCents / 100);
  const badgeClassName = cn("h-auto", className);

  if (balanceCents < 0) {
    return (
      <Badge variant="destructive" className={badgeClassName}>
        {amount}
      </Badge>
    );
  }

  if (balanceCents * 10 < totalCents) {
    return (
      <Badge
        variant="outline"
        className={cn(
          "border-transparent bg-yellow-100 text-yellow-950 dark:bg-yellow-950 dark:text-yellow-100",
          badgeClassName,
        )}>
        {amount}
      </Badge>
    );
  }

  return amount;
}
