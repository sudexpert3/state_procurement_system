import { z } from "zod";

const id = z.number().int().positive("Выберите значение из справочника");
const decimal = (integerDigits: number, precision: number, message: string) =>
  z
    .string()
    .trim()
    .transform((value) => value.replace(",", ".") || "0")
    .pipe(
      z
        .string()
        .regex(
          new RegExp(`^\\d{1,${integerDigits}}(?:\\.\\d{1,${precision}})?$`),
          message,
        ),
    );

const money = decimal(13, 2, "Введите сумму с точностью до двух знаков");
const quantity = decimal(9, 3, "Введите количество с точностью до трёх знаков");

const share = z.object({
  department: id,
  shared_amount: quantity,
  shared_cost: money,
  shared_fund_cost: money,
  shared_inner_cost: money,
});

export const createPositionSchema = z.object({
  plan_purchase: id,
  is_public: z.boolean(),
  num: z.string().trim().max(32, "Номер должен содержать не более 32 символов"),
  detail: z.object({
    title: z.string().trim().min(1, "Укажите наименование предмета закупки"),
    type: z.enum(["product", "job"]),
    okrb_product: id.nullable(),
    val_unit: id.nullable(),
    val_amount: quantity,
    val_currency: z.enum(["BYN", "RUB", "USD", "EUR", "CNY"]),
    fund_cost: money,
    inner_cost: money,
    procedure_months: z.array(z.number().int().min(1).max(12)),
    is_by_organizator: z.boolean(),
    buyer: id.nullable(),
    beneficiary_departments: z.array(id),
  }),
  financing: z.array(
    z.object({
      year: z.number().int().positive("Укажите год финансирования"),
      cost: money,
      functional_class: id.nullable(),
      economic_class: id.nullable(),
      program_class: id.nullable(),
      internal_economic_class: id.nullable(),
      department_code: z.string().trim().max(16),
      unk: z.string().trim().max(32),
      tk_id: z.number().int().min(0).max(2147483647).optional(),
      budget_code: z.number().int().min(0).max(2147483647).optional(),
      budget_code_name: z.string().trim().max(255),
      shares: z.array(share),
    }),
  ),
});

export type CreatePositionValues = z.input<typeof createPositionSchema>;

export const newFinancingLine = (year: number) => ({
  year,
  cost: "0",
  functional_class: null,
  economic_class: null,
  program_class: null,
  internal_economic_class: null,
  department_code: "",
  unk: "",
  budget_code_name: "",
  shares: [],
});
