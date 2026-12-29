import { invoke } from "@tauri-apps/api/core";
import { trace } from "./diary";
import { engine, tr } from "./i18n";

export interface TunnelSpec {
  id: string;
  kind: "local" | "remote" | "dynamic";
  listenPort: number;
  /** If it starts with "/" it is a Unix socket on the server. */
  targetHost: string;
  targetPort: number;
  /** Opens together with the app, without a terminal. */
  autoStart?: boolean;
}

/** The way to the server; empty `kind` = same as the folder. */
export interface Proxy {
  kind: "" | "none" | "socks5" | "http" | "command";
  host: string;
  port: number;
  user: string;
  command: string;
}

export type Protocol = "ssh" | "telnet" | "serial" | "vnc" | "rdp" | "s3" | "webdav" | "ftp";

export interface Session {
  /** Empty in sessions from the first version: it means "ssh". */
  protocol: Protocol | "";
  id: string;
  name: string;
  folder: string;
  host: string;
  port: number;
  user: string;
  auth: "auto" | "password" | "key" | "agent";
  keyPath: string;
  /** OpenSSH certificate; empty = the one next to the key, if there is one. */
  certificate: string;
  /** Path of the agent; empty = the first one that has keys, "none" = no agent. */
  agent: string;
  /** Fingerprint of the only agent key to offer. */
  agentKey: string;
  /** Id of an identity; empty = the sign-in written here, "folder" = same as the folder. */
  identity: string;
  /** Id of a connection; empty = same as the folder, "none" = no jump host. */
  jump: string;
  proxy: Proxy;
  /** Also accepts old, weak algorithms. */
  legacy: boolean;
  /** Follows ~/.ssh/config: what the file says cannot be changed here. */
  linked: boolean;
  /** Id of the team catalog it comes from; empty = it belongs to this computer. */
  team: string;
  tunnels: TunnelSpec[];
  x11: boolean;
  agentForward: boolean;
  /** Seconds between one check of the line and the next; 0 = default. */
  keepalive: number;
  baud: number;
  /** Zero in old sessions: it means 8. */
  dataBits: number;
  parity: "" | "even" | "odd";
  stopBits: number;
  flow: "" | "xonxoff" | "rtscts";
  /** Milliseconds of pause between pasted lines. */
  pasteDelay: number;
  tags: string[];
  /** Empty = same as the folder. */
  env: "" | "none" | "dev" | "test" | "prod";
  favorite: boolean;
  notes: string;
  startCommand: string;
  openWith: "" | "terminal" | "files" | "server";
  /** Color scheme; empty = the one in the settings. */
  scheme: string;
  /** Terminal type; empty = "xterm-256color". */
  termType: string;
  /** One entry per variable: "NAME=value". */
  envVars: string[];
  /** Automatic log; empty = same as the folder. */
  log: "" | "on" | "off";
  /** Command history: empty = same as the settings. */
  history: "" | "on" | "off";
  /** S3, WebDAV and FTP: empty = protected with TLS, "implicit" = TLS from the first byte, "none" = in the clear. */
  tls: "" | "implicit" | "none";
  /** Starting folder of S3, WebDAV and FTP; for S3 it begins with the bucket. */
  base: string;
  /** S3 region; empty = worked out from the address. */
  region: string;
  /** "off" does not keep the previous versions of files changed here. */
  versions: "" | "off";
  /** The terminal keeps running on the server when the line is down, inside tmux. */
  keep: boolean;
  /** Remote desktop: "system" opens it with the system's own program. */
  viewer: "" | "system";
  /** Windows keyboard layout; empty = type with the keyboard of this computer. */
  keyboard: string;
  /** The system's program may share the clipboard with the server. */
  shareClipboard: boolean;
  sound: boolean;
}

/** A shell on this computer; all empty = the system's default. */
export interface Shell {
  name: string;
  program: string;
  args: string[];
  /** WSL distribution. */
  distro: string;
  dir: string;
}

/** Serial port, with the make and model of the device if known. */
export interface Port {
  path: string;
  name: string;
}

export const ENVS: Record<string, string> = { dev: tr("Sviluppo"), test: "Test", prod: tr("Produzione") };

export interface Entry {
  name: string;
  path: string;
  isDir: boolean;
  isLink: boolean;
  size: number;
  mtime: number | null;
  mode: number | null;
  perms: string;
}

export interface Progress {
  file: string;
  done: number;
  total: number;
  skipped: number;
  files: number;
  copied: number;
}

/** A file that is already on the server: the one to copy and the one over there. */
export interface Clash {
  path: string;
  size: number;
  mtime: number | null;
  oldSize: number;
  oldMtime: number | null;
}

/** How a transfer ended. */
export interface Report {
  done: number;
  copied: number;
  skipped: number;
  /** Left as they were, by choice. */
  kept: number;
  /** Path on the server and the name it got on this computer. */
  renamed: [string, string][];
  saved: string[];
  missed: string[];
  /** To be overwritten only with consent: they have not been touched. */
  ask: string[];
  /** They already exist: an answer is needed before starting. */
  clash: Clash[];
  failed: { path: string; reason: string }[];
  /** The line dropped: it resumes with the next connection. */
  lost: boolean;
  /** Between two servers: the line that dropped is the source server's. */
  lostFrom: boolean;
  /** The other files are already in place. */
  late: boolean;
}

export interface Prompt {
  id: string;
  connId: string;
  ask: {
    kind: "hostkey" | "hostchange" | "secret" | "command" | "admin" | "certificate" | "open";
    title: string;
    message: string;
    fields: { label: string; echo: boolean }[];
    canRemember: boolean;
    /** Only for "hostchange": the recorded fingerprints, with their line in the file, and today's. */
    change: { algorithm: string; known: [number, string][]; new: string } | null;
  };
}

export interface Stats {
  load: number;
  cpus: number;
  memUsed: number;
  memTotal: number;
  disk: string;
}

export const isMac = navigator.userAgent.includes("Mac");
export const uid = () => crypto.randomUUID();

export function emptySession(): Session {
  return {
    protocol: "ssh", id: "", name: "", folder: "", host: "", port: 22, user: "",
    auth: "auto", keyPath: "", certificate: "", agent: "", agentKey: "", identity: "", jump: "",
    proxy: { kind: "", host: "", port: 0, user: "", command: "" }, legacy: false, linked: false, team: "", tunnels: [], x11: false, agentForward: false, keepalive: 0, baud: 115200,
    dataBits: 8, parity: "", stopBits: 1, flow: "", pasteDelay: 0,
    tags: [], env: "", favorite: false, notes: "", startCommand: "", openWith: "",
    scheme: "", termType: "", envVars: [], log: "", history: "", versions: "", keep: false, tls: "", base: "", region: "",
    viewer: "", keyboard: "", shareClipboard: false, sound: false,
  };
}

export const PORTS: Record<Protocol, number> = { ssh: 22, telnet: 23, serial: 0, vnc: 5900, rdp: 3389, s3: 443, webdav: 443, ftp: 21 };
/** The usual port, which changes with the protection. */
export const usualPort = (p: Protocol, tls: Session["tls"] = "") => (tls === "implicit" ? 990 : tls === "none" && p !== "ftp" && PLACES.includes(p) ? 80 : PORTS[p]);
export const protocol = (s: Session): Protocol => s.protocol || "ssh";
export const isSsh = (s: Session | null | undefined): s is Session => !!s && protocol(s) === "ssh";

/** A place with files only, without a terminal. */
export const PLACES: Protocol[] = ["s3", "webdav", "ftp"];
export const isPlace = (s: Session | null | undefined): s is Session => !!s && PLACES.includes(protocol(s));
/** Has files to show in the file manager. */
export const hasFiles = (s: Session | null | undefined): s is Session => isSsh(s) || isPlace(s);

/** The user to sign in with: an identity may provide it, see defaults.ts. */
export const lookup = { user: (s: Session) => s.user };

/** Readable address, e.g. `user@host:2222` or `vnc host:5901`. */
export function address(s: Session): string {
  const p = protocol(s);
  if (p === "serial") {
    // The short form used in manuals, e.g. 7E1; the usual one is not written.
    const line = `${s.dataBits || 8}${{ "": "N", even: "E", odd: "O" }[s.parity || ""]}${s.stopBits || 1}`;
    return `${s.host}, ${s.baud} baud${line === "8N1" ? "" : ` ${line}`}`;
  }
  const name = lookup.user(s);
  // An access key is not a name for people to read.
  const user = name && p !== "s3" ? `${name}@` : "";
  const port = s.port === usualPort(p, s.tls) ? "" : `:${s.port}`;
  const base = isPlace(s) ? (s.base ?? "").replace(/^\/*(?=.)/, "/") : "";
  return `${p === "ssh" ? "" : `${p} `}${user}${s.host}${port}${base}`;
}

export const label = (s: Session) => s.name || address(s);

/** Parses `user@host:port`, `ssh user@host -p port`, `vnc://host`, `telnet://host:port`. */
export function parseTarget(text: string): Session | null {
  const url = /^(telnet|vnc|rdp):\/\/(?:([^\s@/]+)@)?(\[[0-9a-fA-F:]+\]|[^\s:@/]+)(?::(\d{1,5}))?\/?$/.exec(text.trim());
  if (url) {
    const kind = url[1] as Protocol;
    const n = url[4] ? +url[4] : PORTS[kind];
    if (n < 1 || n > 65535) return null;
    return { ...emptySession(), protocol: kind, user: url[2] ?? "", host: url[3].replace(/^\[|\]$/g, ""), port: n };
  }
  let t = text.trim().replace(/^ssh(:\/\/|\s+)/, "");
  let port = 22;
  // Solo come opzione a sé: "web-p2" è un nome.
  t = t.replace(/(?:^|\s)-p\s*(\d+)(?=\s|$)/, (_, p) => ((port = +p), " ")).trim();
  const m = /^([^\s@]+)@(\[[0-9a-fA-F:]+\]|[^\s:@/]+)(?::(\d+))?\/?$/.exec(t);
  if (!m) return null;
  if (m[3]) port = +m[3];
  if (port < 1 || port > 65535) return null;
  return { ...emptySession(), user: m[1], host: m[2].replace(/^\[|\]$/g, ""), port };
}

/** A whole pasted address, such as `https://cloud.example.com/dav`: `kind` is the type already chosen. A password written in it is ignored. */
export function parsePlace(text: string, kind: Protocol): Partial<Session> | null {
  const m = /^(https?|davs?|webdavs?|ftps?|ftpes):\/\/(?:([^\s@/:]*)(?::[^\s@/]*)?@)?(\[[0-9a-fA-F:]+\]|[^\s:@/?#]+)(?::(\d{1,5}))?(\/[^\s?#]*)?/i.exec(text.trim());
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  const ftp = scheme.startsWith("ftp");
  const web = ftp ? "ftp" : kind === "s3" ? "s3" : kind === "webdav" || !scheme.startsWith("http") ? "webdav" : null;
  if (!web) return null;
  const plain = (t: string) => { try { return decodeURIComponent(t); } catch { return t; } };
  const tls = scheme === "ftps" ? "implicit" : ftp || /s$/.test(scheme) ? "" : "none";
  const port = m[4] ? +m[4] : usualPort(web, tls);
  if (port < 1 || port > 65535) return null;
  return { protocol: web, tls, host: m[3].replace(/^\[|\]$/g, ""), port, base: plain(m[5] ?? "").replace(/\/+$/, ""), ...(m[2] ? { user: plain(m[2]) } : {}) };
}

/** Adds a hint in plain words to the most common errors. */
export function explain(e: unknown): string {
  trace(e);
  const t = String(e);
  const hints: [RegExp, string][] = [
    // Before the others: these already say who did not answer.
    [/comando del proxy/i, ""],
    [/il proxy .*non risponde/i, tr("Il server non c'entra: controlla l'indirizzo del proxy o la rete da cui ti colleghi.")],
    [/non raggiunge il server/i, tr("Il proxy funziona: controlla l'indirizzo del server, o chiedi a chi gestisce il proxy se è permesso.")],
    [/lookup|resolve|nodename|name or service|host.*(unknown|not known|sconosciuto)/i, tr("L'indirizzo non esiste o manca la connessione a internet. Controlla che il nome sia scritto bene.")],
    [/refused/i, tr("Il computer risponde, ma non accetta connessioni su questa porta. Controlla la porta e che il servizio sia attivo.")],
    [/non risponde|timed? ?out|tempo scaduto/i, tr("Il computer non risponde. Può essere spento, fuori dalla tua rete o protetto da un firewall o una VPN.")],
    [/unreachable|no route/i, tr("Il computer non è raggiungibile da questa rete. Se serve una VPN, attivala e riprova.")],
    [/accesso negato/i, tr("Utente, password o chiave non sono corretti.")],
    [/no common|algorithm/i, tr("Il server conosce solo metodi vecchi. Se è un dispositivo di cui ti fidi, in Modifica, Avanzate accendi la compatibilità per questa connessione.")],
  ];
  const hint = hints.find(([r]) => r.test(t))?.[1];
  return hint ? `${engine(t)}\n${hint}` : engine(t);
}

// Keys must arrive in order: one send at a time, and meanwhile
// whatever is typed is accumulated.
const queue: { ids: string[]; data: string }[] = [];
let sending = false;
export async function write(ids: string[], data: string) {
  const last = queue[queue.length - 1];
  if (last && last.ids.join() === ids.join()) last.data += data;
  else queue.push({ ids, data });
  if (sending) return;
  sending = true;
  try {
    while (queue.length) await invoke("term_write", { ...queue.shift()! });
  } finally {
    sending = false;
  }
}

export function bytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${i && n < 10 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}
