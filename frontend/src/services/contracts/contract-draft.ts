import type { ContractFormInput } from "./contract.schema";
import type { ContractPlanOption } from "./contract-plan-picker";

type ContractDraft = {
  values: ContractFormInput;
  directPlan: ContractPlanOption | null;
};

const draftLifetime = 5 * 60 * 1000;
const drafts = new Map<
  string,
  ContractDraft & { expiresAt: number; timer: ReturnType<typeof setTimeout> }
>();

export function getContractDraft(key: string) {
  const draft = drafts.get(key);
  return draft && draft.expiresAt > Date.now() ? draft : undefined;
}

export function clearContractDraft(key: string) {
  const draft = drafts.get(key);
  if (!draft) return;
  clearTimeout(draft.timer);
  drafts.delete(key);
}

export function saveContractDraft(key: string, draft: ContractDraft) {
  clearContractDraft(key);
  drafts.set(key, {
    ...structuredClone(draft),
    expiresAt: Date.now() + draftLifetime,
    timer: setTimeout(() => drafts.delete(key), draftLifetime),
  });
}
