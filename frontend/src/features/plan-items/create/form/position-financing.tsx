import { useState } from "react";

import { useFieldArray, useFormContext, useWatch } from "react-hook-form";

import { DetailField } from "@/shared/components/detail-field";
import { Button } from "@/shared/components/ui/button";
import { Input } from "@/shared/components/ui/input";
import { formatByn } from "@/shared/lib/helpers/format-money";
import { useInternalEconomicCodes } from "@/shared/lib/react/use-internal-economic-codes";

import { CostDepartmentDrawer } from "../../detail/tabs/info-tab/cost-department-drawer";
import {
  type CreatePositionValues,
  newFinancingLine,
} from "../create-position.schema";

import {
  type LookupOption,
  PositionDecimal,
  PositionLookup,
  PositionSection,
} from "./position-fields";

type Props = {
  year: number;
  departments: LookupOption[];
  functionalCodes: LookupOption[];
  economicCodes: LookupOption[];
  programCodes: LookupOption[];
};

const amount = (value?: string) => Number(value?.replace(",", ".")) || 0;
const optionalNumber = (value: string) =>
  value === "" ? undefined : Number(value);

const FinancingLine = ({
  index,
  departments,
  functionalCodes,
  economicCodes,
  programCodes,
  onRemove,
}: Omit<Props, "year"> & { index: number; onRemove: () => void }) => {
  const { control, register, setValue } =
    useFormContext<CreatePositionValues>();
  const prefix = `financing.${index}` as const;
  const shares = useFieldArray({ control, name: `${prefix}.shares` });
  const [editing, setEditing] = useState<number | null | undefined>();
  const [budgetCode, fundCost, innerCost, allocations, economicClass] =
    useWatch({
      control,
      name: [
        `${prefix}.budget_code`,
        "detail.fund_cost",
        "detail.inner_cost",
        `${prefix}.shares`,
        `${prefix}.economic_class`,
      ],
    });
  const internal = useInternalEconomicCodes(economicClass);
  const initialShare =
    typeof editing === "number" ? allocations[editing] : undefined;

  return (
    <fieldset className="space-y-2 rounded-lg border p-4">
      <legend className="px-2 text-sm font-semibold">
        Строка финансирования {index + 1}
      </legend>
      <div className="flex justify-end">
        <Button type="button" variant="outline" onClick={onRemove}>
          Удалить строку
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <label className="block space-y-1 text-sm font-medium">
          <span>Год финансирования</span>
          <Input
            type="number"
            min={1}
            required
            {...register(`${prefix}.year`, { valueAsNumber: true })}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>УНК заказчика</span>
          <Input maxLength={32} {...register(`${prefix}.unk`)} />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Код ТК</span>
          <Input
            type="number"
            min={0}
            max={2147483647}
            placeholder="По умолчанию"
            {...register(`${prefix}.tk_id`, { setValueAs: optionalNumber })}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Ведомственная классификация</span>
          <Input maxLength={16} {...register(`${prefix}.department_code`)} />
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <PositionLookup
          name={`${prefix}.program_class`}
          label="Программная классификация"
          options={programCodes}
        />
        <PositionLookup
          name={`${prefix}.functional_class`}
          label="Функциональная классификация"
          options={functionalCodes}
        />
        <label className="block space-y-1 text-sm font-medium">
          <span>Код бюджета</span>
          <Input
            type="number"
            min={0}
            max={2147483647}
            placeholder="По умолчанию"
            defaultValue={90000}
            {...register(`${prefix}.budget_code`, {
              setValueAs: optionalNumber,
            })}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          <span>Наименование кода бюджета</span>
          <Input
            maxLength={255}
            placeholder="По умолчанию"
            {...register(`${prefix}.budget_code_name`)}
          />
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-2">
        <PositionLookup
          name={`${prefix}.economic_class`}
          label="Экономическая классификация"
          options={economicCodes}
          onChange={(id) => {
            if (id != null) {
              setValue(`${prefix}.internal_economic_class`, null, {
                shouldDirty: true,
              });
            }
          }}
        />
        <PositionLookup
          name={`${prefix}.internal_economic_class`}
          label="Экономическая классификация внутренняя"
          options={internal.codes.map((code) => ({
            id: code.id,
            label: `${code.code} · ${code.name}`,
          }))}
          emptyMessage={
            internal.isLoading
              ? "Загрузка…"
              : internal.isError
                ? "Не удалось загрузить коды"
                : "Подходящие коды не найдены"
          }
        />
      </div>
      <div className="grid gap-3 md:grid-cols-2"></div>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        <div className="space-y-1">
          <PositionDecimal
            name={`${prefix}.cost`}
            label="Оплата со счетов казначейства, BYN"
            money
          />
          {(budgetCode === undefined || budgetCode === 90000) && (
            <p className="text-muted-foreground text-xs">
              За счет республиканского бюджета
            </p>
          )}
        </div>
        {index === 0 ? (
          <>
            <PositionDecimal
              name="detail.fund_cost"
              label="Оплата со счетов заказчика, BYN"
              money
            />
            <PositionDecimal
              name="detail.inner_cost"
              label="Собственные средства, BYN"
              money
            />
          </>
        ) : (
          <>
            <DetailField
              label="Оплата со счетов заказчика, BYN"
              value={formatByn(amount(fundCost))}
            />
            <DetailField
              label="Собственные средства, BYN"
              value={formatByn(amount(innerCost))}
            />
          </>
        )}
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-medium">
            Сведения о финансировании подразделений
          </h3>
          <Button
            type="button"
            variant="outline"
            onClick={() => setEditing(null)}>
            Добавить подразделение
          </Button>
        </div>
        {shares.fields.map((share, shareIndex) => {
          const allocation = allocations[shareIndex] ?? share;
          return (
            <div
              key={share.id}
              className="bg-muted/50 flex flex-wrap items-center gap-3 rounded-md p-3 text-sm">
              <div className="flex-1">
                <div className="font-medium">
                  {
                    departments.find(({ id }) => id === allocation.department)
                      ?.label
                  }
                </div>
                <div>
                  Количество {allocation.shared_amount} · Всего{" "}
                  {formatByn(
                    amount(allocation.shared_cost) +
                      amount(allocation.shared_fund_cost) +
                      amount(allocation.shared_inner_cost),
                  )}
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditing(shareIndex)}>
                Изменить
              </Button>
              <Button
                type="button"
                variant="ghost"
                onClick={() => shares.remove(shareIndex)}>
                Удалить
              </Button>
            </div>
          );
        })}
      </div>
      {editing !== undefined && (
        <CostDepartmentDrawer
          open
          item={null}
          budgetCostId={null}
          excludedDepartmentIds={allocations
            .filter((_, position) => position !== editing)
            .map(({ department }) => department)}
          onClose={() => setEditing(undefined)}
          draft={{
            initialValues: initialShare && {
              department_id: initialShare.department,
              shared_amount: amount(initialShare.shared_amount),
              shared_cost: amount(initialShare.shared_cost),
              shared_fund_cost: amount(initialShare.shared_fund_cost),
              shared_inner_cost: amount(initialShare.shared_inner_cost),
            },
            onSave: (values) => {
              const share = {
                department: values.department_id,
                shared_amount: String(values.shared_amount),
                shared_cost: String(values.shared_cost),
                shared_fund_cost: String(values.shared_fund_cost),
                shared_inner_cost: String(values.shared_inner_cost),
              };
              if (editing === null) shares.append(share);
              else shares.update(editing, share);
            },
          }}
        />
      )}
    </fieldset>
  );
};

export const PositionFinancing = ({ year, ...lookups }: Props) => {
  const { control } = useFormContext<CreatePositionValues>();
  const financing = useFieldArray({ control, name: "financing" });
  const [lines, fundCost, innerCost] = useWatch({
    control,
    name: ["financing", "detail.fund_cost", "detail.inner_cost"],
  });
  const budgetTotal = lines.reduce(
    (total, line) => total + amount(line.cost),
    0,
  );

  return (
    <PositionSection title="Сведения о финансировании">
      {financing.fields.map((line, index) => (
        <FinancingLine
          key={`${line.id}-${index}`}
          index={index}
          {...lookups}
          onRemove={() => financing.remove(index)}
        />
      ))}
      <Button
        type="button"
        variant="outline"
        onClick={() =>
          financing.append({
            ...newFinancingLine(year),
            unk: "1534",
            department_code: "55",
            tk_id: 104,
            budget_code: 90000,
            budget_code_name: "Республиканский бюджет",
          })
        }>
        Добавить строку финансирования
      </Button>
      {financing.fields.length === 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          <PositionDecimal
            name="detail.fund_cost"
            label="Оплата со счетов заказчика, BYN"
            money
          />
          <PositionDecimal
            name="detail.inner_cost"
            label="Собственные средства, BYN"
            money
          />
        </div>
      )}
      <fieldset className="rounded-lg border p-4">
        <legend className="px-2 text-sm font-semibold">
          Средства и итоги по всей позиции
        </legend>
        <dl className="text-sm">
          <div className="flex justify-between gap-2 font-semibold">
            <dt>Общая сумма</dt>
            <dd>
              {formatByn(budgetTotal + amount(fundCost) + amount(innerCost))}
            </dd>
          </div>
        </dl>
        <p className="text-muted-foreground mt-2 text-sm">Из них</p>
        <dl className="space-y-1 text-sm">
          <div className="flex justify-between gap-2">
            <dt>Оплата со счетов казначейства</dt>
            <dd>{formatByn(budgetTotal)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Оплата со счетов заказчика</dt>
            <dd>{formatByn(amount(fundCost))}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Собственные средства</dt>
            <dd>{formatByn(amount(innerCost))}</dd>
          </div>
        </dl>
      </fieldset>
    </PositionSection>
  );
};
