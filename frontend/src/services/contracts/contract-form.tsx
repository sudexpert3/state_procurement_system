import type { Buyer, Contract } from "@/shared/api/schema";

import { useEffect, useRef, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useDebounceValue } from "@siberiacancode/reactuse";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import { Loader2Icon, PlusIcon } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

import { hasScopedProcurementAccess, useCurrentUser } from "@/services/auth";
import { BuyerForm } from "@/services/buyers";
import { SupplierForm } from "@/services/suppliers";
import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import { DatePickerField } from "@/shared/components/form/date-picker-field";
import { InputField } from "@/shared/components/form/input-field";
import { TextAreaField } from "@/shared/components/form/text-area-field";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/shared/components/ui/combobox";
import { DrawerFooter } from "@/shared/components/ui/drawer";
import { Field, FieldError, FieldLabel } from "@/shared/components/ui/field";
import { formatByn } from "@/shared/lib/helpers/format-money";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";

import {
  type ContractFormInput,
  type ContractFormValues,
  contractSchema,
} from "./contract.schema";
import {
  clearContractDraft,
  getContractDraft,
  saveContractDraft,
} from "./contract-draft";
import {
  type ContractPlanOption,
  ContractPlanPicker,
} from "./contract-plan-picker";
import { ContractSpecificationFields } from "./contract-specification-fields";

const activeBuyersQuery = rqClient.queryOptions("get", "/api/buyers/", {
  params: { query: { is_active: true } },
});

function formatSaveError(value: unknown): string {
  if (Array.isArray(value))
    return value.map(formatSaveError).filter(Boolean).join(" ");
  if (value && typeof value === "object") {
    return Object.values(value).map(formatSaveError).filter(Boolean).join(" ");
  }
  return value == null ? "" : String(value);
}

type ProcurementMethodNode = {
  id: number;
  name: string;
  sub_methods: ProcurementMethodNode[];
};

const flattenProcurementMethods = (
  nodes: ProcurementMethodNode[],
): ProcurementMethodNode[] =>
  nodes.flatMap((node) => [
    node,
    ...flattenProcurementMethods(node.sub_methods),
  ]);

const emptyValues: ContractFormInput = {
  number: "",
  contract_date: null,
  received_date: null,
  plan_item: null,
  supplier: null,
  total_cost: 0,
  buyer: null,
  payment_terms: "",
  planned_delivery_date: null,
  notice: "",
  is_registered_in_treasury: false,
  construction_type: "",
  procurement_method_detail: null,
  fixed_assets_plan_item: "",
  parent_contract: null,
  specification: [],
};

type Props = {
  item: Contract | null;
  initialPlan?: {
    id: number;
    plan_purchase?: number;
    num?: string | null;
    title?: string;
    buyer_detail?: { id: number } | null;
  };
  onCancel: () => void;
  onSuccess: (contract: Contract) => void;
  onOpenLinkedContract?: (contract: Contract) => void;
};

/**
 * Форма договора и добавления строк спецификации. Рендерится в открытом
 * (родителем) `DrawerContent`, чтобы один и тот же компонент можно было
 * использовать и для отдельного Drawer'а «Добавить договор», и как режим
 * «Редактировать» внутри Drawer'а просмотра карточки (см. `contract-detail.tsx`).
 */
export const ContractForm = ({
  item,
  initialPlan,
  onCancel,
  onSuccess,
  onOpenLinkedContract,
}: Props) => {
  const [serverErrors, setServerErrors] = useState<[string, string][]>([]);
  const portalContainerRef = useRef<HTMLDivElement | null>(null);
  const addSupplierButton = useRef<HTMLButtonElement>(null);
  const addBuyerButton = useRef<HTMLButtonElement>(null);
  const supplierSearch = useRef("");
  const [supplierDraft, setSupplierDraft] = useState<string | null>(null);
  const [isAddingBuyer, setIsAddingBuyer] = useState(false);
  const isEdit = item !== null;
  const { data: user } = useCurrentUser();
  const draftKey = `${user?.id}:${initialPlan?.id ?? "registry"}`;
  const [draft] = useState(() =>
    isEdit ? undefined : getContractDraft(draftKey),
  );
  const [isLinking, setIsLinking] = useState(false);
  const linkingRef = useRef(false);
  const [directPlan, setDirectPlan] = useState<ContractPlanOption | null>(
    item
      ? (item.plan_item_detail ?? null)
      : draft
        ? draft.directPlan
        : (initialPlan ?? null),
  );
  const directPlanRef = useRef(directPlan);
  const [attachmentPlan, setAttachmentPlan] =
    useState<ContractPlanOption | null>(initialPlan ?? null);
  const newSpecification = useRef<ContractFormInput["specification"]>([]);
  const attachmentSpecification = useRef<ContractFormInput["specification"]>(
    [],
  );
  const canWriteDirectories = user && !hasScopedProcurementAccess(user);
  const canAddSupplier = !isEdit && canWriteDirectories;
  const [targetContract, setTargetContract] = useState<Contract | null>(null);
  const [contractSearch, setContractSearch] = useState("");
  const search = useDebounceValue(contractSearch.trim(), 300);
  const linkOptions = rqClient.useQuery(
    "get",
    "/api/contracts/",
    { params: { query: { search: search || undefined, limit: 30 } } },
    { enabled: isLinking },
  );

  const suppliersQuery = rqClient.useQuery("get", "/api/suppliers/");
  const suppliers = (suppliersQuery.data ?? []).filter(
    (supplier) => supplier.is_active !== false && supplier.unp?.trim(),
  );
  const buyersQuery = useQuery(activeBuyersQuery);
  const buyers = buyersQuery.data ?? [];
  const procurementMethodsQuery = rqClient.useQuery(
    "get",
    "/api/procurement_methods/",
    { params: { query: { is_active: true } } },
  );
  const procurementMethods = flattenProcurementMethods(
    // TODO: убрать приведение после исправления sub_methods в OpenAPI (см.
    // тот же баг у sub_departments/sub_codes в shared/api/schema/index.ts).
    (procurementMethodsQuery.data ?? []) as unknown as ProcurementMethodNode[],
  );
  // Для выбора основного договора (Доп. соглашения) — тот же приём, что у
  // выбора договора в payment-form.tsx (limit=1000 покрывает весь реестр).
  const contractsQuery = rqClient.useQuery("get", "/api/contracts/", {
    params: { query: { limit: 1000 } },
  });
  const parentContractOptions = (contractsQuery.data?.results ?? []).filter(
    (c) => c.id !== item?.id,
  );

  const createMutation = rqClient.useMutation("post", "/api/contracts/", {
    onSuccess: () => clearContractDraft(draftKey),
  });
  const updateMutation = rqClient.useMutation("patch", "/api/contracts/{id}/");
  const isPending = createMutation.isPending || updateMutation.isPending;

  const formValues: ContractFormInput = item
    ? {
        number: item.number,
        contract_date: item.contract_date ? parseISO(item.contract_date) : null,
        received_date: item.received_date ? parseISO(item.received_date) : null,
        plan_item: item.plan_item ?? null,
        supplier: item.supplier,
        total_cost: Number(item.total_cost),
        buyer: item.buyer ?? null,
        payment_terms: item.payment_terms ?? "",
        planned_delivery_date: item.planned_delivery_date
          ? new Date(item.planned_delivery_date)
          : null,
        notice: item.notice ?? "",
        is_registered_in_treasury: item.is_registered_in_treasury ?? false,
        construction_type: item.construction_type ?? "",
        procurement_method_detail: item.procurement_method_detail ?? null,
        fixed_assets_plan_item: item.fixed_assets_plan_item ?? "",
        parent_contract: item.parent_contract ?? null,
        specification: item.items.map((line) => ({
          line_id: line.id,
          plan_item: line.plan_item ?? null,
          plan_purchase: line.plan_purchase,
          plan_share: line.plan_share,
          title: line.title ?? "",
          contract_amount: line.contract_amount,
          contract_cost: line.contract_cost,
        })),
      }
    : (draft?.values ?? {
        ...emptyValues,
        received_date: new Date(),
        plan_item: initialPlan?.id ?? null,
        buyer: initialPlan?.buyer_detail?.id ?? null,
      });

  const form = useForm<ContractFormInput, unknown, ContractFormValues>({
    resolver: zodResolver(contractSchema),
    defaultValues: formValues,
  });
  const { control, handleSubmit, subscribe } = form;
  useEffect(() => {
    if (isEdit) return;
    return subscribe({
      formState: { values: true },
      callback: ({ values }) => {
        if (!linkingRef.current) {
          saveContractDraft(draftKey, {
            values,
            directPlan: directPlanRef.current,
          });
        }
      },
    });
  }, [draftKey, isEdit, subscribe]);
  const specificationRows = useWatch({ control, name: "specification" });
  const totalCents = specificationRows.reduce(
    (total, line) =>
      total + Math.round((Number(line.contract_cost) || 0) * 100),
    0,
  );
  const alreadyLinked =
    isLinking &&
    targetContract !== null &&
    attachmentPlan !== null &&
    (targetContract.items.length
      ? targetContract.items.some(
          (line) => line.plan_item === attachmentPlan.id,
        )
      : targetContract.plan_item === attachmentPlan.id);

  const switchMode = (linking: boolean) => {
    if (linking === isLinking) return;
    if (linking) {
      newSpecification.current = form.getValues("specification");
    } else {
      attachmentSpecification.current = form.getValues("specification");
    }
    linkingRef.current = linking;
    form.setValue(
      "specification",
      linking ? attachmentSpecification.current : newSpecification.current,
    );
    form.clearErrors();
    setIsLinking(linking);
    setServerErrors([]);
  };

  const handleSuccess = (message: string, contract: Contract) => {
    queryClient.invalidateQueries({ queryKey: ["get", "/api/contracts/"] });
    queryClient.invalidateQueries({
      queryKey: ["get", "/api/contracts/{id}/"],
    });
    queryClient.invalidateQueries({
      queryKey: ["get", "/api/contract_quarterly_finance/"],
    });
    queryClient.invalidateQueries({ queryKey: ["get", "/api/plan_items/"] });
    toast.success(message);
    onSuccess(contract);
  };

  const handleSaveError = (error: unknown) => {
    if (error && typeof error === "object" && !(error instanceof Error)) {
      const fieldLabels: Record<string, string> = {
        number: "№ договора",
        contract_date: "Дата заключения",
        received_date: "Дата поступления в ООБФиЦ",
        supplier: "Поставщик",
        specification: "Спецификация",
        plan_item: "Пункт плана закупок",
        buyer: "Исполнитель",
        total_cost: "Сумма договора",
        planned_delivery_date: "Плановая дата исполнения",
        parent_contract: "Основной договор",
        non_field_errors: "Договор",
        detail: "Договор",
      };
      setServerErrors(
        Object.entries(error).map(([field, messages]) => [
          fieldLabels[field] ?? field,
          formatSaveError(messages),
        ]),
      );
      return;
    }
    handleHttpError(error, "Не удалось сохранить договор", true);
  };

  const attach = async (event: React.FormEvent) => {
    event.preventDefault();
    if (alreadyLinked) return;
    const specification = form.getValues("specification");
    if (!targetContract || !attachmentPlan || !specification.length) {
      setServerErrors([
        [
          "Привязка договора",
          "Выберите договор и пункт плана, затем добавьте строку спецификации.",
        ],
      ]);
      return;
    }
    setServerErrors([]);
    if (!(await form.trigger("specification"))) return;
    updateMutation.mutate(
      {
        params: { path: { id: targetContract.id } },
        body: {
          attachment_plan_item: attachmentPlan.id,
          specification: specification.map(
            ({ plan_share, title, contract_amount, contract_cost }) => ({
              plan_share,
              title,
              contract_amount,
              contract_cost,
            }),
          ),
        },
      },
      {
        onSuccess: (contract) => handleSuccess("Договор привязан", contract),
        onError: handleSaveError,
      },
    );
  };

  const submit = handleSubmit((values) => {
    setServerErrors([]);
    const remaining = new Set(values.specification.map((line) => line.line_id));
    const original = new Map(item?.items.map((line) => [line.id, line]));
    const specification = values.specification.flatMap(
      ({
        line_id,
        plan_item,
        plan_share,
        title,
        contract_amount,
        contract_cost,
      }) => {
        const previous =
          line_id === undefined ? undefined : original.get(line_id);
        if (
          previous &&
          previous.plan_item === plan_item &&
          previous.plan_share === plan_share &&
          (previous.title ?? "") === title &&
          Number(previous.contract_amount) === Number(contract_amount) &&
          Number(previous.contract_cost) === Number(contract_cost)
        ) {
          return [];
        }
        return [
          { id: line_id, plan_share, title, contract_amount, contract_cost },
        ];
      },
    );
    const body = {
      number: values.number,
      contract_date: values.contract_date
        ? format(values.contract_date, "yyyy-MM-dd")
        : null,
      received_date: values.received_date
        ? format(values.received_date, "yyyy-MM-dd")
        : null,
      plan_item: values.plan_item,
      supplier: values.supplier,
      total_cost: values.specification.length
        ? undefined
        : String(values.total_cost),
      buyer: values.buyer,
      payment_terms: values.payment_terms || null,
      // Схема рефайнит planned_delivery_date как обязательное — здесь уже
      // гарантированно не null, типизация z.refine этого не отражает.
      planned_delivery_date: format(
        values.planned_delivery_date!,
        "yyyy-MM-dd",
      ),
      notice: values.notice || null,
      is_registered_in_treasury: values.is_registered_in_treasury,
      construction_type: values.construction_type || null,
      procurement_method_detail: values.procurement_method_detail,
      fixed_assets_plan_item: values.fixed_assets_plan_item || null,
      parent_contract: values.parent_contract,
      specification,
      removed_specification_ids: item?.items
        .filter((line) => !remaining.has(line.id))
        .map((line) => line.id),
    } as unknown as Contract;

    if (item) {
      updateMutation.mutate(
        { params: { path: { id: item.id } }, body },
        {
          onSuccess: (updated) => handleSuccess("Договор обновлён", updated),
          onError: handleSaveError,
        },
      );
    } else {
      createMutation.mutate(
        { body },
        {
          onSuccess: (created) => handleSuccess("Договор добавлен", created),
          onError: handleSaveError,
        },
      );
    }
  });

  return (
    <div ref={portalContainerRef} className="contents">
      {!isEdit && user?.role !== "DEPARTMENT_FINANCIER" && (
        <div className="flex flex-wrap gap-2 px-4 pb-2">
          <Button
            type="button"
            size="sm"
            variant={isLinking ? "outline" : "secondary"}
            aria-pressed={!isLinking}
            disabled={isPending}
            onClick={() => switchMode(false)}>
            Новый договор
          </Button>
          <Button
            type="button"
            size="sm"
            variant={isLinking ? "secondary" : "outline"}
            aria-pressed={isLinking}
            disabled={isPending}
            onClick={() => switchMode(true)}>
            Привязать существующий договор
          </Button>
        </div>
      )}
      <form
        id="contract-form"
        onSubmit={isLinking ? attach : submit}
        className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-2">
        {serverErrors.length > 0 && (
          <ul role="alert" className="text-destructive text-sm">
            {serverErrors.map(([field, message]) => (
              <li key={field}>
                {field} — {message}
              </li>
            ))}
          </ul>
        )}
        {isLinking && (
          <Field>
            <FieldLabel htmlFor="contract-attachment">
              Договор из реестра
            </FieldLabel>
            <Combobox
              items={linkOptions.data?.results ?? []}
              value={targetContract}
              onValueChange={setTargetContract}
              isItemEqualToValue={(option, value) => option?.id === value?.id}
              onInputValueChange={(value, details) => {
                if (details?.reason === "input-change" || !value)
                  setContractSearch(value);
              }}
              filter={null}
              itemToStringLabel={(contract) =>
                [contract?.number, contract?.supplier_detail?.name]
                  .filter(Boolean)
                  .join(" · ")
              }
              itemToStringValue={(contract) =>
                contract ? String(contract.id) : ""
              }>
              <ComboboxInput
                id="contract-attachment"
                className="w-full"
                placeholder="Поиск по номеру или контрагенту"
                showClear
              />
              <ComboboxContent
                portalContainer={portalContainerRef}
                className="min-w-0">
                <ComboboxEmpty>
                  {linkOptions.isFetching
                    ? "Загрузка…"
                    : linkOptions.isError
                      ? "Не удалось загрузить договоры"
                      : "Договоры не найдены"}
                </ComboboxEmpty>
                <ComboboxList>
                  {(contract) => (
                    <ComboboxItem
                      key={contract.id}
                      value={contract}
                      className="wrap-anywhere whitespace-normal">
                      {contract.number}
                      {contract.supplier_detail?.name &&
                        ` · ${contract.supplier_detail.name}`}
                    </ComboboxItem>
                  )}
                </ComboboxList>
              </ComboboxContent>
            </Combobox>
            {targetContract && (
              <p className="text-muted-foreground text-sm">
                Сумма договора {formatByn(targetContract.total_cost)}
              </p>
            )}
            {alreadyLinked && targetContract && (
              <div className="flex flex-wrap items-center gap-2">
                <p role="status" className="text-muted-foreground text-sm">
                  Договор уже привязан к выбранной позиции плана.
                </p>
                {onOpenLinkedContract && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => onOpenLinkedContract(targetContract)}>
                    Открыть договор
                  </Button>
                )}
              </div>
            )}
          </Field>
        )}
        {!isLinking && (
          <>
            <InputField
              control={control}
              name="number"
              id="contract-number"
              label="№ договора"
              placeholder="52311"
              required
            />
            <div className="grid grid-cols-1 gap-2 md:grid-cols-4">
              <DatePickerField
                  control={control}
                  name="received_date"
                  label="Дата поступления в ООБФиЦ"
                  className="w-full"
              />
              <DatePickerField
                  control={control}
                  name="contract_date"
                  label="Дата заключения"
                  placeholder="Выберите дату"
                  className="w-full"
              />
              <DatePickerField
                  control={control}
                  name="planned_delivery_date"
                  label="Плановая дата исполнения"
                  placeholder="Выберите дату"
                  className="w-full"
                  // className="w-fit max-w-full [&_label]:whitespace-nowrap"
              />
            </div>

            <Controller
              name="supplier"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="contract-supplier">
                    Контрагент (поставщик)
                  </FieldLabel>
                  <div className="flex items-center gap-2">
                    <Combobox
                      items={suppliers}
                      value={
                        suppliers.find((s) => s.id === field.value) ??
                        (item?.supplier_detail.id === field.value
                          ? item?.supplier_detail
                          : null)
                      }
                      onValueChange={(supplier) => {
                        supplierSearch.current = "";
                        field.onChange(supplier?.id ?? null);
                      }}
                      onInputValueChange={(value, details) => {
                        if (details.reason === "input-change") {
                          supplierSearch.current = value.trim();
                        }
                      }}
                      isItemEqualToValue={(supplier, selected) =>
                        supplier.id === selected.id
                      }
                      itemToStringLabel={(s) =>
                        s
                          ? [s.name, s.unp && `УНП ${s.unp}`]
                              .filter(Boolean)
                              .join(" · ")
                          : ""
                      }
                      itemToStringValue={(s) => (s ? String(s.id) : "")}
                      autoHighlight>
                      <ComboboxInput
                        id="contract-supplier"
                        className="min-w-0 flex-1"
                        placeholder="Поиск по наименованию или УНП"
                        disabled={suppliersQuery.isLoading}
                        showClear
                        aria-invalid={fieldState.invalid}
                      />
                      <ComboboxContent portalContainer={portalContainerRef}>
                        <ComboboxEmpty>
                          {suppliersQuery.isLoading
                            ? "Загрузка..."
                            : "Не найдено"}
                        </ComboboxEmpty>
                        <ComboboxList>
                          {(s) => (
                            <ComboboxItem key={s.id} value={s}>
                              {s.name} · УНП {s.unp}
                            </ComboboxItem>
                          )}
                        </ComboboxList>
                      </ComboboxContent>
                    </Combobox>
                    {canAddSupplier && (
                      <Button
                        ref={addSupplierButton}
                        type="button"
                        variant="outline"
                        aria-label="Добавить поставщика"
                        disabled={isPending}
                        onClick={() =>
                          setSupplierDraft(supplierSearch.current)
                        }>
                        <PlusIcon aria-hidden="true" size={16} />
                        Добавить
                      </Button>
                    )}
                  </div>
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />

            <Controller
              name="buyer"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="contract-buyer">Закупщик</FieldLabel>
                  <div className="flex items-center gap-2">
                    <Combobox
                      items={buyers}
                      value={buyers.find((b) => b.id === field.value) ?? null}
                      onValueChange={(buyer) =>
                        field.onChange(buyer?.id ?? null)
                      }
                      itemToStringLabel={(b) => b?.shot_name ?? ""}
                      itemToStringValue={(b) => (b ? String(b.id) : "")}
                      autoHighlight>
                      <ComboboxInput
                        id="contract-buyer"
                        className="min-w-0 flex-1"
                        placeholder="Поиск по ФИО..."
                        disabled={buyersQuery.isLoading}
                        showClear
                        aria-invalid={fieldState.invalid}
                      />
                      <ComboboxContent portalContainer={portalContainerRef}>
                        <ComboboxEmpty>
                          {buyersQuery.isLoading ? "Загрузка..." : "Не найдено"}
                        </ComboboxEmpty>
                        <ComboboxList>
                          {(b) => (
                            <ComboboxItem key={b.id} value={b}>
                              {b.shot_name}
                            </ComboboxItem>
                          )}
                        </ComboboxList>
                      </ComboboxContent>
                    </Combobox>
                    {canWriteDirectories && (
                      <Button
                        ref={addBuyerButton}
                        type="button"
                        variant="outline"
                        aria-label="Добавить закупщика"
                        disabled={isPending}
                        onClick={() => setIsAddingBuyer(true)}>
                        <PlusIcon aria-hidden="true" size={16} />
                        Добавить
                      </Button>
                    )}
                  </div>
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />

            <Controller
              name="procurement_method_detail"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>Вид процедуры закупки</FieldLabel>
                  <Combobox
                    items={procurementMethods}
                    value={
                      procurementMethods.find((m) => m.id === field.value) ??
                      null
                    }
                    onValueChange={(method) =>
                      field.onChange(method?.id ?? null)
                    }
                    itemToStringLabel={(m) => m?.name ?? ""}
                    itemToStringValue={(m) => (m ? String(m.id) : "")}
                    autoHighlight>
                    <ComboboxInput
                      placeholder="Поиск по наименованию..."
                      disabled={procurementMethodsQuery.isLoading}
                      showClear
                      aria-invalid={fieldState.invalid}
                    />
                    <ComboboxContent portalContainer={portalContainerRef}>
                      <ComboboxEmpty>
                        {procurementMethodsQuery.isLoading
                          ? "Загрузка..."
                          : "Не найдено"}
                      </ComboboxEmpty>
                      <ComboboxList>
                        {(m) => (
                          <ComboboxItem key={m.id} value={m}>
                            {m.name}
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />

            <InputField
              control={control}
              name="construction_type"
              label="Вид строительных работ / объект строительства"
              placeholder="Необязательно"
            />

            <InputField
              control={control}
              name="fixed_assets_plan_item"
              label="Пункт перечня основных средств"
              placeholder="Необязательно"
            />

            <Controller
              name="parent_contract"
              control={control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>
                    Основной договор (для Доп. соглашений)
                  </FieldLabel>
                  <Combobox
                    items={parentContractOptions}
                    value={
                      parentContractOptions.find((c) => c.id === field.value) ??
                      null
                    }
                    onValueChange={(parent) =>
                      field.onChange(parent?.id ?? null)
                    }
                    itemToStringLabel={(c) => (c ? `${c.number}` : "")}
                    itemToStringValue={(c) => (c ? String(c.id) : "")}
                    autoHighlight>
                    <ComboboxInput
                      placeholder="Поиск по номеру договора..."
                      disabled={contractsQuery.isLoading}
                      showClear
                      aria-invalid={fieldState.invalid}
                    />
                    <ComboboxContent portalContainer={portalContainerRef}>
                      <ComboboxEmpty>
                        {contractsQuery.isLoading
                          ? "Загрузка..."
                          : "Не найдено"}
                      </ComboboxEmpty>
                      <ComboboxList>
                        {(c) => (
                          <ComboboxItem key={c.id} value={c}>
                            {c.number} — {c.supplier_detail.name}
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                  {fieldState.invalid && (
                    <FieldError errors={[fieldState.error]} />
                  )}
                </Field>
              )}
            />

            <TextAreaField
              control={control}
              name="notice"
              label="Примечание / дополнительная информация"
            />

            <Controller
              name="is_registered_in_treasury"
              control={control}
              render={({ field }) => (
                <Field orientation="horizontal">
                  <Checkbox
                    id="contract-registration"
                    checked={field.value}
                    onCheckedChange={(checked) =>
                      field.onChange(checked === true)
                    }
                  />
                  <FieldLabel
                    htmlFor="contract-registration"
                    className="font-normal">
                    Регистрация в территориальном казначействе
                  </FieldLabel>
                </Field>
              )}
            />
            <TextAreaField
              control={control}
              name="payment_terms"
              label="Условия оплаты"
              placeholder="Например: оплата 1 раз в квартал по 18 150,0 р."
            />
          </>
        )}
        {isLinking ? (
          <ContractPlanPicker
            value={attachmentPlan?.id ?? null}
            initialPlan={attachmentPlan ?? initialPlan}
            portalContainer={portalContainerRef}
            onChange={(position) => {
              if (position?.id !== attachmentPlan?.id) {
                form.setValue("specification", []);
              }
              setAttachmentPlan(position);
            }}
          />
        ) : specificationRows.length ? (
          <Field>
            <FieldLabel htmlFor="contract-total-cost">
              Общая сумма договора
            </FieldLabel>
            <output id="contract-total-cost" className="text-lg font-semibold">
              {formatByn(totalCents / 100)}
            </output>
          </Field>
        ) : (
          <InputField
            control={control}
            name="total_cost"
            id="contract-total-cost"
            label="Общая сумма договора"
            className="max-w-xs"
            money
            required
          />
        )}
        {!alreadyLinked && (
          <ContractSpecificationFields
            key={isLinking ? "attachment" : "contract"}
            contract={item}
            form={form}
            initialPlan={
              isLinking ? attachmentPlan : (directPlan ?? initialPlan)
            }
            fixedPlan={isLinking}
            portalContainer={portalContainerRef}
          />
        )}
        {!isLinking && !specificationRows.length && (
          <ContractPlanPicker
            value={directPlan?.id ?? null}
            initialPlan={directPlan}
            portalContainer={portalContainerRef}
            onChange={(position) => {
              directPlanRef.current = position;
              setDirectPlan(position);
              form.setValue("plan_item", position?.id ?? null);
            }}
          />
        )}
      </form>

      {isAddingBuyer && (
        <BuyerForm
          open
          item={null}
          returnFocus={addBuyerButton}
          onClose={() => setIsAddingBuyer(false)}
          onSaved={async (buyer) => {
            if (buyer.is_active === false) return;

            const { queryKey } = activeBuyersQuery;
            await queryClient.cancelQueries({ queryKey, exact: true });
            queryClient.setQueryData<Buyer[]>(queryKey, (current = []) => [
              ...current.filter((entry) => entry.id !== buyer.id),
              buyer,
            ]);
            form.setValue("buyer", buyer.id, {
              shouldDirty: true,
              shouldValidate: true,
            });
          }}
        />
      )}

      {supplierDraft !== null && (
        <SupplierForm
          search={supplierDraft}
          returnFocus={addSupplierButton}
          onClose={() => setSupplierDraft(null)}
          onSaved={(supplier) => {
            if (supplier.is_active !== false) {
              supplierSearch.current = "";
              form.setValue("supplier", supplier.id, {
                shouldDirty: true,
                shouldValidate: true,
              });
            }
          }}
        />
      )}

      <DrawerFooter>
        <Button
          type="submit"
          form="contract-form"
          disabled={isPending || alreadyLinked}>
          {isPending && <Loader2Icon size={16} className="animate-spin" />}
          {isLinking ? "Привязать" : isEdit ? "Сохранить" : "Добавить"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            if (!isEdit && !isLinking) clearContractDraft(draftKey);
            onCancel();
          }}
          disabled={isPending}>
          Отмена
        </Button>
      </DrawerFooter>
    </div>
  );
};
