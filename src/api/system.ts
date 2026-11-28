import { apiGet, apiPost, apiPut } from "./client";
import { postBinary, uploadRaw } from "./server";
import type {
  AuthStatus,
  ConfigResponse,
  ConfigUpdate,
  ConverterInfo,
  GroupsFile,
  HealthResponse,
  NetworkInfo,
  ReviewFile,
  ReviewFolder,
  SecurityUpdate,
  SystemInfo,
  TemplatesFile,
} from "@/types";

export const systemApi = {
  health: () => apiGet<HealthResponse>("/health"),
  getConfig: () => apiGet<ConfigResponse>("/config"),
  updateConfig: (body: ConfigUpdate) => apiPut<ConfigResponse>("/config", body),
  updateSecurity: (body: SecurityUpdate) => apiPut<ConfigResponse>("/config/security", body),
  network: () => apiGet<NetworkInfo>("/network"),

  authStatus: () => apiGet<AuthStatus>("/auth/status"),
  login: (password: string, role: "operator" | "admin" | "viewer" = "operator") =>
    apiPost<{ authenticated: boolean; admin: boolean }>("/auth/login", { password, role }),
  /** "admin": leave the admin login only. */
  logout: (role?: "admin") => apiPost("/auth/logout", { role }),

  getWorkspace: <T>() => apiGet<T>("/workspace"),
  saveWorkspace: <T>(workspace: T) => apiPut<T>("/workspace", workspace),

  getUiSettings: <T>() => apiGet<T>("/ui-settings"),
  saveUiSettings: <T>(s: T) => apiPut<T>("/ui-settings", s),
  info: () => apiGet<SystemInfo>("/system/info"),
  openDataFolder: () => apiPost("/system/open-data-folder"),
  openLogsFolder: () => apiPost("/system/open-logs-folder"),
  fonts: () => apiGet<{ system: string[] }>("/fonts"),

  getGroups: () => apiGet<GroupsFile>("/groups"),
  saveGroups: (groups: GroupsFile) => apiPut<GroupsFile>("/groups", groups),

  getTemplates: () => apiGet<TemplatesFile>("/import/templates"),
  saveTemplates: (t: TemplatesFile) => apiPut<TemplatesFile>("/import/templates", t),
  /** Songs that couldn't be imported, waiting in the server's "Import review" folder. */
  importReview: () => apiGet<ReviewFolder>("/import/review"),
  saveForReview: (name: string, reason: string, body: Blob) => uploadRaw<ReviewFile>("/import/review", { name, reason }, body),
  openReviewFolder: () => apiPost("/import/review/open"),
  /** Whether the server's computer can turn presentations into PDF (PowerPoint or LibreOffice). */
  converter: () => apiGet<ConverterInfo>("/convert/pdf"),
  /** A PowerPoint (or other presentation) file as PDF, made on the server's computer. */
  convertToPdf: async (file: File): Promise<Uint8Array> => {
    const response = await postBinary("/convert/pdf", file, { name: file.name });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      throw new Error(body?.error ?? `The slides could not be converted (${response.status}).`);
    }
    return new Uint8Array(await response.arrayBuffer());
  },
};
