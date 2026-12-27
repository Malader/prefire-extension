export type PingSource = "server" | "region";

export interface ServerPingResult {
  rttMs: number;
  source: PingSource;
  target: string;
}
const LOCATION_PROBES: Readonly<Record<string, string>> = {
  germany: "fsn1-speed.hetzner.com",
  finland: "hel1-speed.hetzner.com",
  netherlands: "ams-nl-ping.vultr.com",
  sweden: "sto-se-ping.vultr.com",
  france: "par-fr-ping.vultr.com",
  "united kingdom": "lon-gb-ping.vultr.com",
  moscow: "ru.edisglobal.com",
  kazakhstan: "mirror.ps.kz",
  poland: "waw-pl-ping.vultr.com",
  spain: "mad-es-ping.vultr.com",
  israel: "tlv-il-ping.vultr.com",
  "united states east": "nj-us-ping.vultr.com",
  "united states west": "sjo-ca-us-ping.vultr.com",
  "united states central": "tx-us-ping.vultr.com",
  "united states south": "ga-us-ping.vultr.com",
  canada: "tor-ca-ping.vultr.com",
  mexico: "mex-mx-ping.vultr.com",
  brazil: "sao-br-ping.vultr.com",
  chile: "scl-cl-ping.vultr.com",
  australia: "syd-au-ping.vultr.com",
  singapore: "sgp-ping.vultr.com",
  japan: "hnd-jp-ping.vultr.com",
  india: "bom-in-ping.vultr.com",
  "south africa": "jnb-za-ping.vultr.com",
};

const LOCATION_ALIASES: Readonly<Record<string, string>> = {
  uk: "united kingdom",
  gb: "united kingdom",
  "great britain": "united kingdom",
  england: "united kingdom",
  london: "united kingdom",
  de: "germany",
  frankfurt: "germany",
  dusseldorf: "germany",
  düsseldorf: "germany",
  falkenstein: "germany",
  nl: "netherlands",
  holland: "netherlands",
  amsterdam: "netherlands",
  se: "sweden",
  stockholm: "sweden",
  fi: "finland",
  helsinki: "finland",
  fr: "france",
  paris: "france",
  ru: "moscow",
  russia: "moscow",
  "russia (moscow)": "moscow",
  kz: "kazakhstan",
  almaty: "kazakhstan",
  pl: "poland",
  warsaw: "poland",
  es: "spain",
  madrid: "spain",
  il: "israel",
  "tel aviv": "israel",
  "us east": "united states east",
  "usa east": "united states east",
  "east us": "united states east",
  "new york": "united states east",
  "north america east": "united states east",
  "us west": "united states west",
  "usa west": "united states west",
  "west us": "united states west",
  "los angeles": "united states west",
  "north america west": "united states west",
  "us central": "united states central",
  "usa central": "united states central",
  dallas: "united states central",
  chicago: "united states central",
  "us south": "united states south",
  atlanta: "united states south",
  miami: "united states south",
  toronto: "canada",
  "sao paulo": "brazil",
  "são paulo": "brazil",
  santiago: "chile",
  sydney: "australia",
  oceania: "australia",
  "southeast asia": "singapore",
  sea: "singapore",
  tokyo: "japan",
  mumbai: "india",
  johannesburg: "south africa",
};

export function normalizeLocationKey(raw: string | null | undefined): string | null {
  const name = (raw ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!name) return null;
  if (Object.hasOwn(LOCATION_ALIASES, name)) return LOCATION_ALIASES[name];
  return Object.hasOwn(LOCATION_PROBES, name) ? name : null;
}

export function probeHostForLocation(raw: string | null | undefined): string | null {
  const key = normalizeLocationKey(raw);
  return key && Object.hasOwn(LOCATION_PROBES, key) ? LOCATION_PROBES[key] : null;
}

export function allProbeHosts(): string[] {
  return [...new Set(Object.values(LOCATION_PROBES))].sort();
}

export type PingQuality = "great" | "ok" | "bad";

export function pingQuality(rttMs: number): PingQuality {
  if (rttMs < 40) return "great";
  if (rttMs < 80) return "ok";
  return "bad";
}

export function formatPingValue(result: ServerPingResult): string {
  const n = String(Math.round(result.rttMs));
  return result.source === "region" ? `≈ ${n}` : n;
}
