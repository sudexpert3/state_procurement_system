import type { Supplier } from "@/shared/api/schema";

import { useCallback, useMemo, useState } from "react";

import { PlusIcon } from "lucide-react";

import { hasScopedProcurementAccess, useCurrentUser } from "@/services/auth";
import { DataTable } from "@/shared/components/data-table/data-table";
import { Button } from "@/shared/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/shared/components/ui/card";

import { createColumns } from "./columns";
import { SupplierForm } from "./supplier-form";
import { SuppliersToolbar } from "./suppliers-toolbar";
import { useSupplierDelete } from "./use-supplier-delete";
import { useSuppliers } from "./use-suppliers";

const SuppliersPage = () => {
  const { data: user } = useCurrentUser();
  const readOnly = hasScopedProcurementAccess(user);
  const {
    search,
    setSearch,
    unpFilter,
    setUnpFilter,
    data,
    isLoading,
    invalidate,
  } = useSuppliers();

  const { handleDelete, deletingId } = useSupplierDelete(invalidate);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<Supplier | null>(null);

  const handleAdd = () => {
    setEditingItem(null);
    setDrawerOpen(true);
  };

  const handleEdit = useCallback((item: Supplier) => {
    setEditingItem(item);
    setDrawerOpen(true);
  }, []);

  const columns = useMemo(
    () =>
      createColumns(handleEdit, handleDelete, deletingId).filter(
        (column) => !readOnly || column.id !== "actions",
      ),
    [handleEdit, handleDelete, deletingId, readOnly],
  );

  return (
    <Card className="max-w-full flex-1 gap-2 bg-transparent ring-0">
      <CardHeader>
        <CardTitle>Поставщики</CardTitle>
        <CardDescription>Справочник контрагентов</CardDescription>
        {!readOnly && (
          <CardAction>
            <Button onClick={handleAdd}>
              <PlusIcon size={16} />
              Добавить
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex min-h-0 flex-1 flex-col">
        <DataTable
          data={data}
          columns={columns}
          isLoading={isLoading}
          fillAvailableHeight
          actions={() => (
            <div className="py-4">
              <SuppliersToolbar
                search={search}
                onSearchChange={setSearch}
                unpFilter={unpFilter}
                onUnpFilterChange={setUnpFilter}
              />
            </div>
          )}
        />
      </CardContent>

      <SupplierForm
        open={drawerOpen}
        item={editingItem}
        onClose={() => setDrawerOpen(false)}
        onSuccess={invalidate}
      />
    </Card>
  );
};

export const Component = SuppliersPage;
