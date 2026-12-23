import type { User } from "@/shared/api/schema";

export const hasScopedProcurementAccess = (user: User | undefined) =>
  user?.role === "PURCHASING_SPECIALIST" ||
  user?.role === "DEPARTMENT_FINANCIER";
