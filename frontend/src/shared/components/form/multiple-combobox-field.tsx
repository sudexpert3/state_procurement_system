import type { ComboboxRootProps } from "@base-ui/react";
import type { ComponentProps } from "react";

import { XIcon } from "lucide-react";
import {
  type Control,
  Controller,
  type FieldValues,
  type Path,
} from "react-hook-form";

import { Badge } from "@/shared/components/ui/badge";
import { Button } from "@/shared/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/shared/components/ui/field";
import { cn } from "@/shared/lib/utils";

import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "../ui/combobox";

type ComboboxItem = {
  id: string | number;
  value: string;
};

type ComboboxFieldProps<
  TFieldValues extends FieldValues,
  TItem extends ComboboxItem,
> = {
  control: Control<TFieldValues>;
  name: Path<TFieldValues>;
  label?: string;
  items: TItem[];
  showClear?: boolean;
  autoHighlight?: boolean;
  placeholder?: string;
  chipsClassName?: string;
  className?: string;
  // Поле почти всегда используется внутри Drawer — попап по умолчанию
  // порталится в document.body и конкурирует по z-index с самим Drawer
  // (оба z-50, см. drawer.tsx): клики по пунктам списка проваливались на
  // элементы формы под попапом. Тот же приём, что у одиночных Combobox в
  // department-limit-form.tsx — порталить попап В ref самого DrawerContent.
  portalContainer?: ComponentProps<typeof ComboboxContent>["portalContainer"];
} & Omit<
  ComboboxRootProps<TItem, false>,
  "value" | "onValueChange" | "items" | "multiple"
>;

// Намеренно НЕ используем встроенный multiple-режим Combobox (ComboboxChips +
// value как массив) — на нём повторный клик по уже выбранному пункту
// добавлял дубль вместо переключения (баг всплыл именно в связке с Drawer,
// см. чат/CurrentStatus.md). Вместо этого: обычный одиночный Combobox только
// для ДОБАВЛЕНИЯ (из списка исключены уже выбранные — дубль физически
// невозможен), выбранные коды — отдельным блоком бейджей с кнопкой удаления.
// Удаление из бейджей возвращает код обратно в список Combobox.
export const ComboboxMultipleField = <
  TFieldValues extends FieldValues,
  TItem extends ComboboxItem,
>({
  control,
  name,
  label,
  items,
  showClear = true,
  autoHighlight,
  placeholder,
  chipsClassName,
  className,
  portalContainer,
  ...props
}: ComboboxFieldProps<TFieldValues, TItem>) => {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const selected: TItem[] = field.value ?? [];
        const selectedIds = new Set(selected.map((item) => item.id));
        // Уже выбранные коды убраны из списка добавления — выбрать один и
        // тот же код дважды физически нельзя.
        const availableItems = items.filter(
          (item) => !selectedIds.has(item.id),
        );

        const handleAdd = (item: TItem | null) => {
          if (!item) return;
          field.onChange([...selected, item]);
        };

        const handleRemove = (id: TItem["id"]) => {
          field.onChange(selected.filter((item) => item.id !== id));
        };

        return (
          <Field data-invalid={fieldState.invalid} className={className}>
            {label && <FieldLabel>{label}</FieldLabel>}
            <Combobox
              {...props}
              items={availableItems}
              value={null}
              onValueChange={handleAdd}
              itemToStringLabel={(item: TItem | null) => item?.value ?? ""}
              itemToStringValue={(item: TItem | null) =>
                item ? String(item.id) : ""
              }
              autoHighlight={autoHighlight}>
              <ComboboxInput
                placeholder={placeholder}
                showClear={showClear}
                aria-invalid={fieldState.invalid}
              />
              <ComboboxContent portalContainer={portalContainer}>
                <ComboboxEmpty>Ничего не найдено</ComboboxEmpty>
                <ComboboxList>
                  {(item: TItem) => (
                    <ComboboxItem key={item.id} value={item}>
                      {item.value}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>

            {selected.length > 0 && (
              <div className={cn("flex flex-wrap gap-1.5", chipsClassName)}>
                {selected.map((item) => (
                  <Badge
                    key={item.id}
                    variant="secondary"
                    className="h-auto max-w-full gap-1 py-1 pr-1">
                    <span className="max-w-80 truncate" title={item.value}>
                      {item.value}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="-mr-0.5 size-4 opacity-60 hover:opacity-100"
                      onClick={() => handleRemove(item.id)}>
                      <XIcon />
                    </Button>
                  </Badge>
                ))}
              </div>
            )}

            {fieldState.invalid && (
              <FieldError>{fieldState.error?.message}</FieldError>
            )}
          </Field>
        );
      }}
    />
  );
};
