import type { Department } from "@/shared/api/schema";
import type { components } from "@/shared/api/schema/generated";

import { useState } from "react";

import { Loader2Icon, PencilIcon } from "lucide-react";
import { toast } from "sonner";

import { rqClient } from "@/shared/api/instance";
import { DetailField } from "@/shared/components/detail-field";
import { Button } from "@/shared/components/ui/button";
import { Checkbox } from "@/shared/components/ui/checkbox";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/shared/components/ui/drawer";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";

type Props = {
  detailId: number | null;
  departments: readonly components["schemas"]["Department"][];
  canEdit: boolean;
  onSuccess: () => void;
};

const flattenDepartments = (nodes: Department[]): Department[] =>
  nodes.flatMap((node) => [node, ...flattenDepartments(node.sub_departments)]);

export const EditableBeneficiaryDepartmentsField = ({
  detailId,
  departments,
  canEdit,
  onSuccess,
}: Props) => {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const departmentsQuery = rqClient.useQuery(
    "get",
    "/api/departments/",
    {},
    { enabled: open },
  );
  const mutation = rqClient.useMutation(
    "patch",
    "/api/plan_items_details/{id}/",
  );
  const options = new Map(
    departments.map((department) => [department.id, department]),
  );
  for (const department of flattenDepartments(
    (departmentsQuery.data ?? []) as unknown as Department[],
  )) {
    options.set(department.id, department);
  }

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (detailId === null || mutation.isPending) return;

    mutation.mutate(
      {
        params: { path: { id: detailId } },
        body: { beneficiary_departments: selected },
      },
      {
        onSuccess: () => {
          toast.success("Подразделения обновлены");
          setOpen(false);
          onSuccess();
        },
        onError: (error) =>
          handleHttpError(error, "Не удалось изменить подразделения", true),
      },
    );
  };

  return (
    <>
      <DetailField
        label="Подразделения-бенефициары"
        value={
          departments
            .map((department) => department.short_name || department.full_name)
            .join(", ") || "Не указаны"
        }
        action={
          canEdit && (
            <Button
              variant="ghost"
              size="icon"
              className="size-5"
              aria-label="Изменить подразделения-бенефициары"
              disabled={detailId === null}
              onClick={() => {
                setSelected(departments.map((department) => department.id));
                setOpen(true);
              }}>
              <PencilIcon size={12} className="text-muted-foreground" />
            </Button>
          )
        }
      />

      <Drawer open={open} onOpenChange={setOpen} direction="right">
        <DrawerContent className="flex flex-col">
          <DrawerHeader>
            <DrawerTitle>Изменить подразделения-бенефициары</DrawerTitle>
          </DrawerHeader>
          <form
            id="beneficiary-departments-edit-form"
            onSubmit={submit}
            className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 py-2">
            {departmentsQuery.isLoading && <p>Загрузка подразделений…</p>}
            {departmentsQuery.isError && (
              <p role="alert">Не удалось загрузить справочник подразделений</p>
            )}
            {[...options.values()].map((department) => (
              <label
                key={department.id}
                className="flex items-start gap-2 text-sm">
                <Checkbox
                  checked={selected.includes(department.id)}
                  disabled={mutation.isPending}
                  onCheckedChange={(checked) =>
                    setSelected((previous) =>
                      checked
                        ? [...previous, department.id]
                        : previous.filter((id) => id !== department.id),
                    )
                  }
                />
                {department.full_name || department.short_name}
              </label>
            ))}
          </form>
          <DrawerFooter>
            <Button
              type="submit"
              form="beneficiary-departments-edit-form"
              disabled={mutation.isPending}>
              {mutation.isPending && (
                <Loader2Icon size={16} className="animate-spin" />
              )}
              Сохранить
            </Button>
            <DrawerClose asChild>
              <Button type="button" variant="outline">
                Отмена
              </Button>
            </DrawerClose>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    </>
  );
};
