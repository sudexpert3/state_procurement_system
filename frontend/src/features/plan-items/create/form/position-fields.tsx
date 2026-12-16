import type { ReactNode } from "react";
import type { FieldPathByValue } from "react-hook-form";
import type { CreatePositionValues } from "../create-position.schema";

import { useId } from "react";

import { useController, useFormContext } from "react-hook-form";

import { MoneyInput } from "@/shared/components/form/money-input";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/shared/components/ui/combobox";
import { Input } from "@/shared/components/ui/input";

export type LookupOption = { id: number; label: string };

export const PositionLookup = ({
  name,
  label,
  options,
  required = false,
  emptyMessage = "Значения не найдены",
  onChange,
}: {
  name: FieldPathByValue<CreatePositionValues, number | null>;
  label: string;
  options: LookupOption[];
  required?: boolean;
  emptyMessage?: string;
  onChange?: (id: number | null) => void;
}) => {
  const { field, fieldState } = useController<CreatePositionValues>({ name });
  const inputId = useId();
  return (
    <div className="min-w-0 space-y-1">
      <label htmlFor={inputId} className="text-sm font-medium">
        {label}
      </label>
      <Combobox
        items={options}
        value={options.find((option) => option.id === field.value) ?? null}
        onValueChange={(option) => {
          const value = option?.id ?? (required ? 0 : null);
          if (value !== field.value) {
            field.onChange(value);
            onChange?.(value);
          }
        }}
        itemToStringLabel={(option) => option.label}
        itemToStringValue={(option) => String(option.id)}>
        <ComboboxInput
          id={inputId}
          aria-required={required}
          aria-invalid={fieldState.invalid}
          placeholder="Найти в справочнике…"
          showClear
        />
        <ComboboxContent>
          <ComboboxEmpty>{emptyMessage}</ComboboxEmpty>
          <ComboboxList>
            {(option: LookupOption) => (
              <ComboboxItem key={option.id} value={option}>
                {option.label}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      {fieldState.error && (
        <p className="text-destructive text-sm">{fieldState.error.message}</p>
      )}
    </div>
  );
};

export const PositionDecimal = ({
  name,
  label,
  money,
}: {
  name: FieldPathByValue<CreatePositionValues, string>;
  label: string;
  money?: boolean;
}) => {
  const { control } = useFormContext<CreatePositionValues>();
  const {
    field,
    fieldState: { error },
  } = useController({ name, control });

  return (
    <label className="block space-y-1 text-sm font-medium">
      <span>{label}</span>
      {money ? (
        <MoneyInput
          {...field}
          onValueChange={field.onChange}
          aria-invalid={Boolean(error)}
        />
      ) : (
        <Input {...field} inputMode="decimal" aria-invalid={Boolean(error)} />
      )}
      {error && <span className="text-destructive">{error.message}</span>}
    </label>
  );
};

export const PositionSection = ({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) => (
  <section className="bg-card space-y-4 rounded-lg border p-4">
    <h2 className="text-lg font-semibold">{title}</h2>
    {children}
  </section>
);
