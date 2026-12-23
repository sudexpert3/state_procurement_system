import type { CustomCategory } from "@/shared/api/schema";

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

import { useCustomCategories } from "./hooks/use-custom-categories";
import { useCustomCategoryDelete } from "./hooks/use-custom-category-delete";
import { createColumns } from "./columns";
import { CustomCategoriesToolbar } from "./custom-categories-toolbar";
import { CustomCategoryForm } from "./custom-category-form";

const CustomCategoriesPage = () => {
  const { data: user } = useCurrentUser();
  const readOnly = hasScopedProcurementAccess(user);
  const { search, setSearch, data, isLoading, invalidate } =
    useCustomCategories();

  const { handleDelete, deletingId } = useCustomCategoryDelete(invalidate);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CustomCategory | null>(null);

  const handleAdd = () => {
    setEditingItem(null);
    setDrawerOpen(true);
  };

  const handleEdit = useCallback((item: CustomCategory) => {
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
        <CardTitle>Кастомные категории</CardTitle>
        <CardDescription>
          Произвольная группировка внутренних кодов ЭКР (не связана с
          естественной иерархией классификатора) — используется как фильтр на
          странице «Распределение лимитов»
        </CardDescription>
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
          cellClassName=""
          fillAvailableHeight
          actions={() => (
            <div className="py-4">
              <CustomCategoriesToolbar
                search={search}
                onSearchChange={setSearch}
              />
            </div>
          )}
        />
      </CardContent>

      <CustomCategoryForm
        open={drawerOpen}
        item={editingItem}
        onClose={() => setDrawerOpen(false)}
        onSuccess={invalidate}
      />
    </Card>
  );
};

export const Component = CustomCategoriesPage;
