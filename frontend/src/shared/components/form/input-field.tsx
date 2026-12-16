import type { InputHTMLAttributes } from "react";

import {
  type Control,
  Controller,
  type FieldValues,
  type Path,
} from "react-hook-form";

import { Field, FieldError, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { RequiredField } from "../ui/required-field";

import { MoneyInput } from "./money-input";

export const InputField = <TFieldValues extends FieldValues>({
  name,
  control,
  label,
  required,
  money,
  allowNegative,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  control: Control<TFieldValues>;
  name: Path<TFieldValues>;
  label?: string;
  className?: string;
  inputClassName?: string;
  money?: boolean;
  allowNegative?: boolean;
}) => {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        return (
          <Field data-invalid={fieldState.invalid} className={props.className}>
            {label && (
              <FieldLabel htmlFor={props.id}>
                {label} {required && <RequiredField />}
              </FieldLabel>
            )}
            {money ? (
              <MoneyInput
                {...props}
                {...field}
                onValueChange={field.onChange}
                allowNegative={allowNegative}
                required={required}
                aria-invalid={fieldState.invalid}
                className={props.inputClassName}
              />
            ) : (
              <Input
                {...props}
                {...field}
                aria-invalid={fieldState.invalid}
                className={props.inputClassName}
              />
            )}
            {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
          </Field>
        );
      }}
    />
  );
};
