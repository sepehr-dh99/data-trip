// v0.26 (board AF): data source Duplicate / Export / Import wire types. Mirrors crates/datatrip-core/src/source_transfer.rs.
import type { Driver } from "../types";

/** What goes into an export file besides the connection settings (always included). */
export interface SourceExportOptions {
  folders: boolean;
  scope: boolean;
  production: boolean;
  profiles: boolean;
}

export type ImportRowStatus = "new" | "same" | "diff";
export type ImportAction = "add" | "skip" | "both" | "replace";

export interface ProfileUse {
  name: string;
  kind: "adds" | "uses" | "differs" | "missing";
}

export interface ImportRow {
  index: number;
  name: string;
  driver: Driver;
  target: string;
  production: boolean;
  folder: string | null;
  status: ImportRowStatus;
  differs: "type" | "file" | "host" | "port" | "database" | "user" | null;
  existingId: string | null;
  existingProduction: boolean;
  action: ImportAction;
  bothName: string;
  secrets: number;
  ssh: ProfileUse | null;
  vault: ProfileUse | null;
}

export interface ImportPreview {
  version: number;
  exportedBy: string | null;
  exportedAt: string | null;
  encrypted: boolean;
  sealed: number;
  unlocked: boolean;
  secretsBlocked: boolean;
  rows: ImportRow[];
}

export interface ImportChoice {
  index: number;
  action: ImportAction;
}

export interface ImportOutcome {
  added: number;
  keptBoth: number;
  replaced: number;
  skipped: number;
  secretsSaved: number;
  sshAdded: number;
  vaultAdded: number;
  folders: { name: string; color: string | null; icon: string | null }[];
  ids: string[];
}

export interface TransferPolicy {
  passwordExport: boolean;
}
