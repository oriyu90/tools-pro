export type AssetKind = "audio" | "image" | "video" | "document" | "pdf" | "spreadsheet" | "presentation" | "drawing" | "model3d" | "archive" | "font" | "other";
export type AssetScope = "media" | "project";
export interface Asset {
  id: string;
  scope: AssetScope;
  appId?: string;          // origin app
  projectId?: string;      // when scope === "project"
  name: string;
  kind: AssetKind;
  mime: string;
  size: number;
  blobPath: string;        // OPFS path (or "idb:<id>" fallback)
  favorite: boolean;
  trashedAt?: number;
  createdAt: number;
  updatedAt: number;
  meta: Record<string, unknown>; // app-specific (duration, sampleRate, peaks path...)
}
export interface Folder { id: string; name: string; parentId?: string; createdAt: number }
export interface Project {
  id: string; appId: string; name: string;
  assetId?: string;        // main asset
  data: Record<string, unknown>; // non-destructive edit state
  createdAt: number; updatedAt: number;
}
export class ToolsProError extends Error {
  constructor(public code: string, message: string, public action?: string) {
    super(message); this.name = "ToolsProError";
  }
}
export function uid(): string {
  return `${Date.now().toString(36)}-${crypto.getRandomValues(new Uint32Array(2)).join("").slice(0, 10)}`;
}
export function kindFromMime(mime: string, name = ""): AssetKind {
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime === "application/pdf") return "pdf";
  if (/spreadsheet|excel|csv/.test(mime)) return "spreadsheet";
  if (/presentation|powerpoint/.test(mime)) return "presentation";
  if (/zip|tar|gzip|archive|compressed/.test(mime)) return "archive";
  if (/font/.test(mime) || /\.(ttf|otf|woff2?)$/i.test(name)) return "font";
  if (/text|markdown|document|word/.test(mime) || /\.(md|txt|docx?)$/i.test(name)) return "document";
  if (/\.(stl|obj|gltf|glb)$/i.test(name)) return "model3d";
  if (/\.(dxf|svg)$/i.test(name)) return "drawing";
  return "other";
}
