import { z } from "zod";

const nonNegativeNumber = z.coerce
  .number<number>({ error: "Введите число" })
  .min(0, "Значение не может быть отрицательным");

const money = nonNegativeNumber.refine(
  (value) => /^\d{1,13}(?:\.\d{1,2})?$/.test(String(value)),
  "Введите сумму с точностью до двух знаков",
);

export const costDepartmentSchema = z.object({
  department_id: z.number().positive("Выберите подразделение"),
  shared_amount: nonNegativeNumber.refine(
    (value) => /^\d{1,9}(?:\.\d{1,3})?$/.test(String(value)),
    "Введите количество с точностью до трёх знаков",
  ),
  shared_cost: money,
  shared_inner_cost: money,
  shared_fund_cost: money,
});

export type CostDepartmentFormInput = z.input<typeof costDepartmentSchema>;
export type CostDepartmentFormValues = z.output<typeof costDepartmentSchema>;
