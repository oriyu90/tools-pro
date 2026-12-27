import catalog from "../catalog.json";

export interface CategoryDef { id: string; nameJa: string; nameEn: string }
export interface AppDef {
  id: string; path: string; category: string; order: number; phase: number;
  status: "available" | "soon" | "future";
  nameJa: string; nameEn: string; taglineJa: string; taglineEn: string;
  icon: string; accent: string; accepts: string[]; produces: string[];
  shellBudgetKB: number; permissions: string[]; aliases: string[];
}
export const catalogData = catalog as unknown as {
  schemaVersion: number;
  site: { name: string; origin: string; taglineJa: string; taglineEn: string };
  categories: CategoryDef[]; reservedPaths: string[]; apps: AppDef[];
};
export const apps = catalogData.apps;
export const categories = catalogData.categories;
export const availableApps = apps.filter((a) => a.status === "available");
export function appById(id: string): AppDef | undefined { return apps.find((a) => a.id === id); }
