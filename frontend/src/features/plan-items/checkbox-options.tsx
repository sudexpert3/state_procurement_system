type Props = {
  label: string;
  options: { id: number; label: string }[];
  selected: number[];
  onChange: (selected: number[]) => void;
  disabled?: boolean;
};

export const CheckboxOptions = ({
  label,
  options,
  selected,
  onChange,
  disabled,
}: Props) => (
  <fieldset className="space-y-2" disabled={disabled}>
    <legend className="text-sm font-medium">{label}</legend>
    <div className="flex flex-wrap gap-2">
      {options.map((option) => (
        <label
          key={option.id}
          className="inline-flex items-center gap-2 rounded-md border px-2 py-1 text-sm">
          <input
            type="checkbox"
            checked={selected.includes(option.id)}
            onChange={(event) =>
              onChange(
                event.target.checked
                  ? [...selected, option.id]
                  : selected.filter((id) => id !== option.id),
              )
            }
          />
          {option.label}
        </label>
      ))}
    </div>
  </fieldset>
);
