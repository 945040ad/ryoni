export type OmpSettingType = "boolean" | "number" | "string" | "enum" | "array" | "record";

export type OmpSettingValue = null | boolean | number | string | OmpSettingValue[] | { [key: string]: OmpSettingValue };

export interface OmpSetting {
  key: string;
  category: string;
  type: OmpSettingType;
  value?: OmpSettingValue;
  description: string;
  options?: string[];
  overridden: boolean;
  projectOverride: boolean;
  redacted?: boolean;
  credentialConfigured?: boolean;
  editable: boolean;
}

export interface OmpSettingsCatalog {
  settings: OmpSetting[];
  project?: string;
  specialized?: OmpSpecializedSettings;
}

export interface OmpSpecializedModel {
  id: string;
  provider: string;
  selector: string;
  name: string;
  kind: "search" | "judge" | "embedding" | "tiny";
}

export interface OmpTinyModel {
  id: string;
  name: string;
  description: string;
  state?: "downloading" | "ready" | "failed";
  progress?: number;
  verifying?: boolean;
}

export interface OmpSpecializedSettings {
  models?: OmpSpecializedModel[];
  local?: OmpTinyModel[];
}

export type OmpSpecializedRole = "web" | "judge" | "tiny";

export type OmpSettingsRequest =
  | { op: "omp-settings"; project?: string }
  | { op: "omp-setting-set"; project?: string; key: string; value: OmpSettingValue }
  | { op: "omp-setting-reset"; project?: string; key: string }
  | { op: "omp-specialized-settings"; refresh?: boolean; progressOnly?: boolean }
  | { op: "omp-role-set"; role: OmpSpecializedRole; model: string }
  | { op: "omp-setting-credential"; key: string; value?: string }
  | { op: "omp-tiny-model-download"; model: string };
