export interface ActiveSession {
  server: string;
  username: string;
  password: string;
  customUserAgent?: string;
}

const STREAM_PATHS = ["/live/", "/movie/", "/series/", "/timeshift/"];

/**
 * Sanitiza o User-Agent removendo quebras de linha e caracteres não-ASCII
 * que podem quebrar o player nativo (ExoPlayer/AVPlayer).
 */
export function getSanitizedUserAgent(rawUa?: string): string {
  const cleaned = (rawUa || "")
    .trim()
    .replace(/[^\x20-\x7E]/g, "")
    .trim();
  return cleaned || "GoldCastPlayer/1.0 (Linux; Android TV)";
}

/**
 * Retorna os headers padrão para qualquer requisição de stream remoto.
 */
export function buildPlaybackHeaders(session: ActiveSession | null, url: string): Record<string, string> {
  if (!session || !/^https?:\/\//i.test(url)) return {};
  return {
    "User-Agent": getSanitizedUserAgent(session.customUserAgent),
  };
}

/**
 * Se a URL salva (ex: Favoritos ou Continuar Assistindo) pertencer a um servidor
 * ou senha antigos, reconstrói automaticamente usando a sessão atual.
 */
export function normalizeStreamUrl(savedUrl: string, session: ActiveSession | null): string {
  if (!session || !savedUrl || !/^https?:\/\//i.test(savedUrl)) return savedUrl;

  try {
    const parsed = new URL(savedUrl);
    const path = parsed.pathname;
    const matchedPrefix = STREAM_PATHS.find((prefix) => path.includes(prefix));

    if (!matchedPrefix) return savedUrl;

    const startIndex = path.indexOf(matchedPrefix);
    const tail = path.substring(startIndex); // ex: /live/user_antigo/pass_antigo/12345.ts
    const segments = tail.split("/").filter(Boolean); // ["live", "user", "pass", "12345.ts"]

    if (segments.length >= 4) {
      const streamType = segments[0];
      const streamFile = segments.slice(3).join("/");
      const baseServer = session.server.replace(/\/+$/, "");
      return `${baseServer}/${streamType}/${encodeURIComponent(session.username)}/${encodeURIComponent(session.password)}/${streamFile}${parsed.search}`;
    }
  } catch {
    return savedUrl;
  }

  return savedUrl;
}
