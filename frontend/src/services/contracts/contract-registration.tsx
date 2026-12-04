import type { Contract } from "@/shared/api/schema";

import { useState } from "react";

import { rqClient } from "@/shared/api/instance";
import { queryClient } from "@/shared/api/query-client";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/shared/components/ui/alert-dialog";
import { Button } from "@/shared/components/ui/button";
import { handleHttpError } from "@/shared/lib/helpers/handle-http-error";

export function ContractRegistration({
  item,
  onUpdated,
}: {
  item: Contract;
  onUpdated?: (updated: Contract) => void;
}) {
  const [registrationOpen, setRegistrationOpen] = useState(false);
  const [date, setDate] = useState("");
  const register = rqClient.useMutation("patch", "/api/contracts/{id}/");

  return (
    <div onClick={(event) => event.stopPropagation()}>
      <Button
        onClick={() => {
          setDate("");
          setRegistrationOpen(true);
        }}>
        Регистрация
      </Button>
      <AlertDialog open={registrationOpen} onOpenChange={setRegistrationOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Регистрация договора</AlertDialogTitle>
            <AlertDialogDescription>
              Укажите дату заключения договора.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              register.mutate(
                {
                  params: { path: { id: item.id } },
                  body: { contract_date: date },
                },
                {
                  onSuccess: (updated) => {
                    queryClient.invalidateQueries({
                      queryKey: ["get", "/api/contracts/"],
                    });
                    onUpdated?.(updated);
                    setRegistrationOpen(false);
                  },
                  onError: (error) =>
                    handleHttpError(
                      error,
                      "Не удалось зарегистрировать договор",
                      true,
                    ),
                },
              );
            }}>
            <label className="flex flex-col gap-2">
              Дата заключения
              <input
                className="rounded-md border p-2"
                required
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </label>
            <AlertDialogFooter className="mt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRegistrationOpen(false)}>
                Отмена
              </Button>
              <Button type="submit" disabled={!date || register.isPending}>
                ОК
              </Button>
            </AlertDialogFooter>
          </form>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
