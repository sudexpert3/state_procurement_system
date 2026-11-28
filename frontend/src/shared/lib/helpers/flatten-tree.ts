import type { Department, InternalEconomicCode } from "@/shared/api/schema";

// Используется на всех страницах с деревом подразделений (`/api/departments/`)
// или дерева внутренних кодов ЭКР (`/api/internal_economic_code/`) — ранее
// было 3+ дублированные копии по фичам (contracts/payments/plan-items/
// department-limits/reports), вынесено в shared (features друг друга
// импортировать не могут).
export const flattenDepartments = (nodes: Department[]): Department[] =>
  nodes.flatMap((node) => [node, ...flattenDepartments(node.sub_departments)]);

// Присваиваемый внутренний код ЭКР — только лист дерева (промежуточные узлы
// раздел/подраздел/вид не выбираются напрямую как держатель лимита/фильтр).
export const flattenInternalCodeLeaves = (
  nodes: InternalEconomicCode[],
): InternalEconomicCode[] =>
  nodes.flatMap((node) =>
    node.sub_codes.length === 0
      ? [node]
      : flattenInternalCodeLeaves(node.sub_codes),
  );
