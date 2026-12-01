// Error text → troubleshooting article id (v0.15/v0.17). Kept apart from the article texts (./articles) so the
// "What does this mean?" button can be decided at startup while the articles themselves load on first use.

const SQL_DRIVERS = ["postgres", "mysql", "sqlite", "mssql"] as const;

/**
 * Error text → troubleshooting article (first match wins). `vault`: only for data sources using Vault; `drivers`:
 * only for those drivers (Redis / Kafka command errors never lead to SQL articles and vice versa).
 */
export const ERROR_HELP: { re: RegExp; id: string; vaultOnly?: boolean; drivers?: readonly string[] }[] = [
  // v0.17: Redis / Kafka command errors
  { re: /WRONGTYPE|wrong number of arguments|unknown (sub)?command|syntax error|Unbalanced (single )?quotes|closing quote must be followed|is not an integer|out of range|not a valid float|Command name must be valid UTF-8|Transactions \(MULTI|Streaming commands|SELECT is not supported|^Empty command|connection is read-only/i, id: "trouble-redis-command", drivers: ["redis"] },
  { re: /READONLY|\bMOVED \d|\bASK \d|CROSSSLOT|CLUSTERDOWN|TRYAGAIN|\bOOM\b|maxmemory|\bLOADING\b|\bBUSY\b|MASTERDOWN|MISCONF|NOREPLICAS|NOPERM|NOSCRIPT|EXECABORT/, id: "trouble-redis-server", drivers: ["redis"] },
  { re: /Unknown command "|^Usage: |Expected name=value|Unknown (produce|create topic) argument|Unknown consume option|must be a number, got|needs a value|Unbalanced quotes in command|produce needs at least|Cannot parse timestamp|Unknown start position|^Empty command|connection is read-only/i, id: "trouble-kafka-command", drivers: ["kafka"] },
  { re: /already exists|Unknown ?topic ?or ?part|Topic "[^"]*" (not found|has no partition|is not available)|Invalid ?replication ?factor|Invalid ?partitions|Policy ?violation|authorization ?failed|must be Empty|Non ?empty ?group|Message ?size ?too ?large|Record ?too ?large|Consumer group "[^"]*" not found|has partitions 0/i, id: "trouble-kafka-admin", drivers: ["kafka"] },
  { re: /Kubernetes-internal|host name not found/i, id: "trouble-kafka-host" },
  { re: /advertise|No messages arrived within|partition leaders/i, id: "trouble-kafka-no-messages" },
  { re: /BrokerTransportFailure|bootstrap servers can be reached|Kafka handshake failed|Could not connect to Kafka/i, id: "trouble-kafka-transport" },
  { re: /SSH_HOST_|host key (has )?changed|host key is not trusted|not trusted yet/i, id: "trouble-ssh-hostkey" },
  { re: /\bvault\b[^]*?(permission denied|invalid token|expired|403|missing client token)|token (has )?expired/i, id: "trouble-vault-expired" },
  { re: /permission denied|password authentication failed|role .* does not exist|access denied|login failed/i, id: "trouble-vault-denied", vaultOnly: true },
  { re: /LIBFFI|libffi|GLIBC_|version `[^']*' not found/i, id: "trouble-appimage-ai" },
  { re: /Updates aren't set up/i, id: "trouble-updates" },
  { re: /matches more than one data source/i, id: "trouble-cross-ambiguous", drivers: SQL_DRIVERS },
  { re: /No data source named|is neither a database nor a schema|is not a database on/i, id: "cross-source", drivers: SQL_DRIVERS },
  { re: /connection (was )?(closed|reset|lost|aborted)|broken pipe|server closed the connection|lost connection|server has gone away|unexpected eof|terminating connection/i, id: "trouble-connection-lost" },
  { re: /connection refused|timed out|could not translate host|name or service not known|failed to lookup address|no route to host|nodename nor servname|No such host/i, id: "trouble-cant-connect" },
  { re: /password authentication failed|Access denied for user|Login failed for user|authentication failed|WRONGPASS|NOAUTH/i, id: "trouble-auth" },
];

/** The troubleshooting article for an error (pure; `driver` = the data source's driver when known). */
export function errorArticleFor(msg: string, ctx: { vault?: boolean; driver?: string } = {}): string | null {
  for (const m of ERROR_HELP) {
    if (m.vaultOnly && !ctx.vault) continue;
    if (m.drivers && !(ctx.driver && m.drivers.includes(ctx.driver))) continue;
    if (m.re.test(msg)) return m.id;
  }
  return null;
}
