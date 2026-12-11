// The Vault profiles dialog (vaultDialog.ts) loads on first use: keeps it out of the initial web bundle.
type Opts = Parameters<typeof import("./vaultDialog").openVaultProfilesDialog>[0];

export function openVaultProfiles(o?: Opts): void {
  void import("./vaultDialog").then((m) => m.openVaultProfilesDialog(o));
}
