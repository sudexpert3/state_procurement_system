import type { ComponentProps } from "react";

import { useState } from "react";

import { formatMoneyInput } from "@/shared/lib/helpers/format-money";

import { Input } from "../ui/input";

type Props = Omit<
  ComponentProps<typeof Input>,
  "type" | "inputMode" | "value" | "defaultValue" | "onChange" | "min" | "step"
> & {
  value?: string | number | null;
  onValueChange: (value: string) => void;
  allowNegative?: boolean;
};

export const MoneyInput = ({
  value,
  onValueChange,
  allowNegative = false,
  onBlur,
  placeholder = "0,00",
  ...props
}: Props) => {
  const [draft, setDraft] = useState<{ display: string; value: string }>();
  const showDraft =
    draft &&
    (draft.value === value ||
      (typeof value === "number" &&
        Object.is(draft.value === "" ? NaN : Number(draft.value), value)));

  return (
    <Input
      {...props}
      type="text"
      inputMode="decimal"
      placeholder={placeholder}
      value={showDraft ? draft.display : formatMoneyInput(value)}
      onChange={(event) => {
        const display = event.currentTarget.value
          .replace(/\s/g, "")
          .replace(".", ",");
        if (!/^-?\d*(?:,\d{0,2})?$/.test(display)) return;
        if (!allowNegative && display.startsWith("-")) return;

        const canonical = /\d/.test(display)
          ? display
              .replace(/^(-?),/, (_, sign: string) => `${sign}0,`)
              .replace(/,$/, "")
              .replace(",", ".")
          : "";
        setDraft({ display, value: canonical });
        onValueChange(canonical);
      }}
      onBlur={(event) => {
        setDraft(undefined);
        onBlur?.(event);
      }}
    />
  );
};
