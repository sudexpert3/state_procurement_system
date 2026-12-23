import { useEffect, useState } from "react";

import { format, isValid, parse } from "date-fns";
import { CalendarIcon } from "lucide-react";
import {
  type Control,
  Controller,
  type FieldValues,
  type Path,
} from "react-hook-form";

import { Button } from "@/shared/components/ui/button";
import { Calendar } from "@/shared/components/ui/calendar";
import { Field, FieldError, FieldLabel } from "@/shared/components/ui/field";
import { Input } from "@/shared/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/shared/components/ui/popover";
import { cn } from "@/shared/lib/utils";

export function DatePickerField<TFieldValues extends FieldValues>({
  label,
  control,
  name,
  placeholder,
  disabled = false,
  className,
  dateFormat = "dd.MM.yyyy",
}: {
  label?: string;
  name: Path<TFieldValues>;
  control: Control<TFieldValues>;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  dateFormat?: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");

  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <DatePickerControl
          field={field}
          fieldState={fieldState}
          text={text}
          setText={setText}
          open={open}
          setOpen={setOpen}
          name={name}
          label={label}
          placeholder={placeholder}
          disabled={disabled}
          className={className}
          dateFormat={dateFormat}
        />
      )}
    />
  );
}

function DatePickerControl({
  field,
  fieldState,
  text,
  setText,
  open,
  setOpen,
  name,
  label,
  placeholder,
  disabled,
  className,
  dateFormat,
}: {
  field: {
    value: Date | undefined;
    onChange: (value: Date | undefined) => void;
    onBlur: () => void;
  };
  fieldState: { invalid: boolean; error?: { message?: string } };
  text: string;
  setText: (value: string) => void;
  open: boolean;
  setOpen: (value: boolean) => void;
  name: string;
  label?: string;
  placeholder?: string;
  disabled: boolean;
  className?: string;
  dateFormat: string;
}) {
  useEffect(() => {
    setText(field.value ? format(field.value, dateFormat) : "");
  }, [field.value, dateFormat, setText]);

  return (
    <Field className={cn("w-40", className)} data-invalid={fieldState.invalid}>
      {label && <FieldLabel htmlFor={name}>{label}</FieldLabel>}
      <div className="flex gap-1">
        <Input
          id={name}
          value={text}
          placeholder={placeholder ?? "ДД.ММ.ГГГГ"}
          disabled={disabled}
          aria-invalid={fieldState.invalid}
          inputMode="numeric"
          onChange={(event) => {
            const text = event.target.value;
            setText(text);
            if (!text) {
              field.onChange(undefined);
              return;
            }
            const digits = text.replace(/\D/g, "").slice(0, 8);
            const normalized =
              digits.length > 4
                ? `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`
                : digits.length > 2
                  ? `${digits.slice(0, 2)}.${digits.slice(2)}`
                  : digits;
            if (normalized !== text) setText(normalized);
            if (digits.length !== 8) return;
            const parsed = parse(normalized, dateFormat, new Date());
            if (isValid(parsed) && format(parsed, dateFormat) === normalized) {
              field.onChange(parsed);
            }
          }}
          onBlur={(event) => {
            field.onBlur();
            const digits = event.target.value.replace(/\D/g, "");
            if (digits.length !== 8) {
              setText(field.value ? format(field.value, dateFormat) : "");
              return;
            }
            const parsed = parse(
              `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`,
              dateFormat,
              new Date(),
            );
            if (isValid(parsed)) {
              field.onChange(parsed);
              setText(format(parsed, dateFormat));
            } else {
              setText(field.value ? format(field.value, dateFormat) : "");
            }
          }}
          className="min-w-0"
        />
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              disabled={disabled}
              size="icon"
              aria-label="Открыть календарь">
              <CalendarIcon />
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="single"
              selected={field.value}
              onSelect={(date) => {
                field.onChange(date);
                setText(date ? format(date, dateFormat) : "");
                setOpen(false);
              }}
              defaultMonth={field.value}
              captionLayout="dropdown"
              startMonth={new Date(1900, 0)}
              endMonth={new Date(2100, 11)}
            />
          </PopoverContent>
        </Popover>
      </div>
      {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
    </Field>
  );
}
