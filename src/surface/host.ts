import { DEFAULT_HOST, HOSTS, parseHost, type AionHost } from "../core/host";

/**
 * The host that opened this window (v0.11): the server that launches Aion's window adds `&host=<id>` to its address when
 * it is not Codex. Only a known id is accepted — the page never shows a name it was merely handed. Embedded views and
 * windows opened before v0.11 have none: Codex, as before.
 */
export function surfaceHost(search: string = typeof location === "undefined" ? "" : location.search): AionHost {
  return HOSTS[parseHost(new URLSearchParams(search).get("host")) ?? DEFAULT_HOST];
}
