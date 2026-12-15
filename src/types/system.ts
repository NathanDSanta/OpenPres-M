export type HealthResponse = {
  status: string;
  version: string;
};

export type ConfigResponse = {
  api_port: number;
  data_dir: string;
  remote_access: boolean;
  /** The operator password is set. */
  password_set: boolean;
  admin_password_set: boolean;
  /** Viewers (the Android app) may watch the screens and listen to the buses. */
  viewers?: boolean;
  viewer_password_set?: boolean;
  server_id: string;
  /** Set by the admin; "" = the computer's name. */
  server_name: string;
  display_name: string;
  ffmpeg_path: string;
  /** The Soniox key for live text is set (servers before live text: absent). */
  speech_key_set?: boolean;
  /** Masked: dots and its last four characters. */
  speech_key?: string;
  version: string;
};

export type ConfigUpdate = {
  api_port?: number;
  ffmpeg_path?: string;
  /** "" removes it. */
  speech_key?: string;
};

export type SecurityUpdate = {
  remote_access?: boolean;
  operator_password?: string;
  admin_password?: string;
  viewers?: boolean;
  /** "" removes it. */
  viewer_password?: string;
};

export type NetworkInfo = {
  remote_access: boolean;
  port: number;
  urls: string[];
};

export type Shading = "darken" | "lighten" | "none";

export interface GroupClass {
  name: string;
  color: string;
  numbered: boolean;
  count: number;
  shading: Shading;
}

export interface GroupsFile {
  classes: GroupClass[];
}

export interface ImportTemplate {
  id: string;
  name: string;
  prefix: string[];
  repeat: string[];
  start: number;
}

/** The template the import uses by itself for each shape of song (null: "Verse 1", "Chorus"…). */
export interface AutoTemplates {
  /** Only verses (1., 2., 3.), no chorus. */
  verses: string | null;
  /** The chorus comes second, after verse 1. */
  chorus_second: string | null;
  /** Every verse has its own chorus. */
  chorus_each: string | null;
  /** Anything else. */
  other: string | null;
}

export interface TemplatesFile {
  templates: ImportTemplate[];
  /** Older servers don't have it. */
  auto?: AutoTemplates | null;
}

/** A song the import couldn't read, kept on the server to be added by hand. */
export interface ReviewFile {
  name: string;
  bytes: number;
}
/** What can turn presentations into PDF on the server's computer. */
export interface ConverterInfo {
  available: boolean;
  with: "PowerPoint" | "LibreOffice" | null;
}
export interface ReviewFolder {
  /** Where the "Import review" folder is on the server's computer. */
  folder: string;
  files: ReviewFile[];
}

export interface AuthStatus {
  password_required: boolean;
  /** The admin and operator passwords are set. */
  set_up: boolean;
  /** Logged in (operator or admin). */
  authenticated: boolean;
  /** Logged in as the admin. */
  admin: boolean;
  /** What this browser may do ("viewer": watch screens and listen to buses only). */
  access?: "none" | "viewer" | "operator" | "admin";
  /** The admin lets viewers (the Android app) watch. */
  viewers?: boolean;
  /** Viewers need their own password. */
  viewer_password_required?: boolean;
}

export type Power = "active" | "standby" | "sleep";

/** What a server says about itself (public). */
export interface ServerInfo {
  id: string;
  name: string;
  host: string;
  version: string;
  /** The oldest manager that can manage it (compatibility.json). */
  oldest_manager?: string;
  power: Power;
  port: number;
  set_up: boolean;
  starts_with_computer: boolean;
  /** New versions install by themselves when nothing is live. */
  auto_update: boolean;
  /** The admin chose betas for this server, the Manager and the apps (servers from 0.7 on). */
  beta_program?: boolean;
  /** The arrangement songs are presented with when they have no default of their own and
   *  have one of this name ("" for the written order). Servers that don't say can't. */
  default_arrangement?: string;
}

/** A newer version of OpenPres (GitHub Releases). */
export interface AvailableUpdate {
  version: string;
  /** As people see it: "0.7.0.3 beta" (servers from 0.7 on). */
  name?: string;
  /** Release notes (Markdown). */
  notes: string;
  date: string | null;
}

/** The server's own updates (`/server/update`). */
export type UpdateStatus = {
  current: string;
  /** As people see it: "0.7.0", "0.7.0.3 beta" (servers from 0.7 on). */
  current_name?: string;
  /** Betas are offered too: the beta program (servers from 0.7 on). */
  beta?: boolean;
  /** An installed release (test builds don't update themselves). */
  supported: boolean;
  available: AvailableUpdate | null;
  error: string | null;
  checked_at_ms: number | null;
  /** Updates install by themselves (Settings → System). */
  automatic: boolean;
  /** An automatic update is waiting for the server to be free: why. */
  waiting: string | null;
} & (
  | { state: "idle" | "checking" | "installing" }
  | { state: "downloading"; done: number; total: number | null }
);

export interface OutputWindow {
  screen_id: string;
  display_id: string;
  visible: boolean;
}

/** A server found on the network by the manager. */
export interface FoundServer {
  id: string;
  name: string;
  host: string;
  addresses: string[];
  port: number;
  power: string;
  version: string;
  /** Empty from older servers. */
  oldest_manager?: string;
}

export interface LocalServerStatus {
  running: boolean;
  port: number;
  info: ServerInfo | null;
  host: string;
  /** A server has run on this computer before. */
  has_data: boolean;
  /** This computer is used as a server (chosen when OpenPres first opened); null: not chosen yet. */
  choice: boolean | null;
  /** Its server is set up (has passwords). */
  set_up: boolean;
  /** The server's program is installed on this computer (it's a program of its own). */
  installed: boolean;
}

export interface SystemInfo {
  version: string;
  os: string;
  arch: string;
  cpus: number;
  uptime_s: number;
  data_dir: string;
  /** The server's log files (one a day, the last 14 days). */
  logs_dir: string;
  api_port: number;
  remote_access: boolean;
  lan_ip: string | null;
  ffmpeg: { path: string; bundled: boolean; version: string | null; error: string | null };
  audio_host: string;
  open_audio_devices: string[];
  displays: number;
  media: { count: number; bytes: number };
  presentations: number;
  bibles: number;
}
