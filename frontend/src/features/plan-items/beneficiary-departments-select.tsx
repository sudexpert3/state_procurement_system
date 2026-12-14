import type { ComponentProps } from "react";

import { useId } from "react";

import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
  ComboboxValue,
  useComboboxAnchor,
} from "@/shared/components/ui/combobox";
import { Field, FieldLabel } from "@/shared/components/ui/field";

type Props = {
  options: { id: number; label: string }[];
  selected: number[];
  onChange: (selected: number[]) => void;
  disabled?: boolean;
  portalContainer?: ComponentProps<typeof ComboboxContent>["portalContainer"];
};

export const BeneficiaryDepartmentsSelect = ({
  options,
  selected,
  onChange,
  disabled,
  portalContainer,
}: Props) => {
  const inputId = useId();
  const anchor = useComboboxAnchor();
  const labels = new Map(options.map(({ id, label }) => [id, label]));
  const labelFor = (id: number) => labels.get(id) ?? String(id);

  return (
    <Field>
      <FieldLabel htmlFor={inputId}>
        В чьих интересах проводится закупка
      </FieldLabel>
      <Combobox
        multiple
        items={options.map(({ id }) => id)}
        value={selected}
        onValueChange={onChange}
        itemToStringLabel={labelFor}
        itemToStringValue={String}
        disabled={disabled}>
        <ComboboxChips ref={anchor}>
          <ComboboxValue>
            {(values: number[]) =>
              values.map((value) => (
                <ComboboxChip key={value}>{labelFor(value)}</ComboboxChip>
              ))
            }
          </ComboboxValue>
          <ComboboxChipsInput id={inputId} placeholder="Поиск подразделений…" />
          <ComboboxTrigger
            type="button"
            aria-label="Открыть список подразделений"
          />
        </ComboboxChips>
        <ComboboxContent anchor={anchor} portalContainer={portalContainer}>
          <ComboboxEmpty>Подразделения не найдены</ComboboxEmpty>
          <ComboboxList>
            {(id: number) => (
              <ComboboxItem key={id} value={id}>
                {labelFor(id)}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    </Field>
  );
};
