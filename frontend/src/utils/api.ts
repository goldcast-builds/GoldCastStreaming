import AsyncStorage from "@react-native-async-storage/async-storage";
import { getDeviceId } from "./device";

const BASE_URL = (process.env.EXPO_PUBLIC_BACKEND_URL || "").trim().replace(/\/+$/, "");
const LOCAL_LISTS_KEY = "goldcast_local_m3u_lists";
const LOCAL_ITEMS_PREFIX = "goldcast_local_m3u_items_";
const ACTIVE_KEY = "goldcast_active_list";

export type ListType = "xtream" | "m3u_url" | "m3u_file";

export interface IPTVList {
  id: string;
  device_id: string;
  name: string;
  type: ListType;
  server?: string;
  username?: string;
  m3u_url?: string;
  status: "connected" | "updating" | "offline" | "error";
  meta: {
    channels_count?: number | null;
    movies_count?: number | null;
    series_count?: number | null;
    expiration_date?: string | null;
    max_connections?: string | null;
    active_connections?: string | null;
  };
  created_at: string;
  last_updated?: string | null;
}

export interface Category {
  category_id: string;
  category_name: string;
}

interface ParsedM3UData {
  liveCategories: Category[];
  liveStreams: any[];
  vodCategories: Category[];
  vodStreams: any[];
  seriesCategories: Category[];
  seriesStreams: any[];
}

function normalizeM3UInputUrl(raw: string): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) {
    throw new Error("Informe o link completo da lista M3U (começando com http:// ou https://).");
  }
  if (/^username=/i.test(trimmed)) {
    throw new Error(
      "Link incompleto: cole a URL completa com http://servidor:porta/get.php?" + trimmed
    );
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error("URL inválida: o link da lista precisa começar com http:// ou https://");
  }
  return trimmed;
}

function parseM3UContent(content: string): ParsedM3UData {
  const lines = content.split(/\r?\n/);
  const liveCatMap = new Map<string, string>();
  const vodCatMap = new Map<string, string>();
  const seriesCatMap = new Map<string, string>();

  const liveStreams: any[] = [];
  const vodStreams: any[] = [];
  const seriesStreams: any[] = [];

  let currentExtInf: string | null = null;
  let counter = 1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    if (line.startsWith("#EXTINF:")) {
      currentExtInf = line;
      continue;
    }

    if (line.startsWith("#")) continue;

    if (/^https?:\/\//i.test(line)) {
      const info = currentExtInf || "";
      currentExtInf = null;

      const nameMatch = info.match(/,(.*)$/);
      const name = (nameMatch?.[1] || `Canal ${counter}`).trim();
      const logoMatch = info.match(/tvg-logo="([^"]*)"/i);
      const groupMatch = info.match(/group-title="([^"]*)"/i);
      const tvgIdMatch = info.match(/tvg-id="([^"]*)"/i);

      const groupName = (groupMatch?.[1] || "Geral").trim() || "Geral";
      const catId = groupName.toLowerCase().replace(/\s+/g, "_");
      const logo = logoMatch?.[1] || "";
      const lowerUrl = line.toLowerCase();

      const itemBase = {
        num: counter,
        stream_id: counter,
        series_id: counter,
        id: counter,
        name,
        stream_icon: logo,
        cover: logo,
        category_id: catId,
        epg_channel_id: tvgIdMatch?.[1] || null,
        url: line,
        direct_source: line,
      };

      if (lowerUrl.includes("/movie/") || /\.(mp4|mkv|avi)(\?|$)/i.test(lowerUrl)) {
        vodCatMap.set(catId, groupName);
        vodStreams.push({
          ...itemBase,
          container_extension: lowerUrl.match(/\.([a-z0-9]+)(?:\?|$)/i)?.[1] || "mp4",
        });
      } else if (lowerUrl.includes("/series/") || /S\d{1,2}E\d{1,2}/i.test(name)) {
        seriesCatMap.set(catId, groupName);
        seriesStreams.push(itemBase);
      } else {
        liveCatMap.set(catId, groupName);
        liveStreams.push(itemBase);
      }

      counter++;
    }
  }

  const toCats = (map: Map<string, string>): Category[] =>
    Array.from(map.entries()).map(([category_id, category_name]) => ({
      category_id,
      category_name,
    }));

  return {
    liveCategories: toCats(liveCatMap),
    liveStreams,
    vodCategories: toCats(vodCatMap),
    vodStreams,
    seriesCategories: toCats(seriesCatMap),
    seriesStreams,
  };
}

async function getLocalLists(): Promise<IPTVList[]> {
  try {
    const raw = await AsyncStorage.getItem(LOCAL_LISTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

async function saveLocalLists(lists: IPTVList[]): Promise<void> {
  await AsyncStorage.setItem(LOCAL_LISTS_KEY, JSON.stringify(lists));
}

async function getLocalParsed(listId: string): Promise<ParsedM3UData | null> {
  try {
    const raw = await AsyncStorage.getItem(`${LOCAL_ITEMS_PREFIX}${listId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

async function request<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  if (!BASE_URL) {
    throw new Error("Servidor backend não configurado nesta versão do aplicativo.");
  }
  const url = `${BASE_URL}/api${path}`;
  const res = await fetch(url, {
    ...opts,
    headers: {
      "Content-Type": "application/json",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { detail: text };
  }
  if (!res.ok) {
    const msg = (data && (data.detail || data.message)) || `Erro ${res.status}`;
    throw new Error(typeof msg === "string" ? msg : "Erro desconhecido");
  }
  return data as T;
}

export async function listLists(): Promise<IPTVList[]> {
  if (!BASE_URL) {
    return getLocalLists();
  }
  const deviceId = await getDeviceId();
  return request(`/lists?device_id=${encodeURIComponent(deviceId)}`);
}

export async function createXtream(input: {
  name: string;
  server: string;
  username: string;
  password: string;
}): Promise<IPTVList> {
  const device_id = await getDeviceId();
  return request(`/lists/xtream`, {
    method: "POST",
    body: JSON.stringify({ device_id, ...input }),
  });
}

export async function createM3UUrl(input: { name: string; url: string }): Promise<IPTVList> {
  const validUrl = normalizeM3UInputUrl(input.url);
  const device_id = await getDeviceId();

  if (!BASE_URL) {
    const res = await fetch(validUrl, {
      headers: { "User-Agent": "IPTVSmartersPro", Accept: "*/*" },
    });
    if (!res.ok) {
      throw new Error(`Falha ao baixar lista M3U (HTTP ${res.status}). Verifique o link e o servidor.`);
    }
    const content = await res.text();
    if (!content.includes("#EXTINF") && !content.includes("#EXTM3U")) {
      throw new Error("O link informado não retornou uma lista M3U válida.");
    }

    const parsed = parseM3UContent(content);
    const id = `local_${Date.now()}`;
    const newList: IPTVList = {
      id,
      device_id,
      name: input.name || "Minha Lista M3U",
      type: "m3u_url",
      m3u_url: validUrl,
      status: "connected",
      meta: {
        channels_count: parsed.liveStreams.length,
        movies_count: parsed.vodStreams.length,
        series_count: parsed.seriesStreams.length,
      },
      created_at: new Date().toISOString(),
      last_updated: new Date().toISOString(),
    };

    const existing = await getLocalLists();
    await saveLocalLists([...existing, newList]);
    await AsyncStorage.setItem(`${LOCAL_ITEMS_PREFIX}${id}`, JSON.stringify(parsed));
    return newList;
  }

  return request(`/lists/m3u-url`, {
    method: "POST",
    body: JSON.stringify({ device_id, name: input.name, url: validUrl }),
  });
}

export async function createM3UFile(input: { name: string; content: string }): Promise<IPTVList> {
  const device_id = await getDeviceId();
  if (!BASE_URL) {
    const parsed = parseM3UContent(input.content);
    const id = `local_${Date.now()}`;
    const newList: IPTVList = {
      id,
      device_id,
      name: input.name || "Arquivo M3U",
      type: "m3u_file",
      status: "connected",
      meta: {
        channels_count: parsed.liveStreams.length,
        movies_count: parsed.vodStreams.length,
        series_count: parsed.seriesStreams.length,
      },
      created_at: new Date().toISOString(),
    };
    const existing = await getLocalLists();
    await saveLocalLists([...existing, newList]);
    await AsyncStorage.setItem(`${LOCAL_ITEMS_PREFIX}${id}`, JSON.stringify(parsed));
    return newList;
  }
  return request(`/lists/m3u-file`, {
    method: "POST",
    body: JSON.stringify({ device_id, ...input }),
  });
}

export async function deleteList(id: string): Promise<{ ok: boolean }> {
  if (!BASE_URL || id.startsWith("local_")) {
    const existing = await getLocalLists();
    await saveLocalLists(existing.filter((l) => l.id !== id));
    await AsyncStorage.removeItem(`${LOCAL_ITEMS_PREFIX}${id}`);
    return { ok: true };
  }
  return request(`/lists/${id}`, { method: "DELETE" });
}

export async function refreshList(id: string): Promise<IPTVList> {
  if (!BASE_URL || id.startsWith("local_")) {
    const existing = await getLocalLists();
    const target = existing.find((l) => l.id === id);
    if (!target || !target.m3u_url) throw new Error("Lista local não encontrada.");
    const res = await fetch(target.m3u_url, {
      headers: { "User-Agent": "IPTVSmartersPro", Accept: "*/*" },
    });
    if (!res.ok) throw new Error(`Erro HTTP ${res.status} ao atualizar lista.`);
    const content = await res.text();
    const parsed = parseM3UContent(content);
    await AsyncStorage.setItem(`${LOCAL_ITEMS_PREFIX}${id}`, JSON.stringify(parsed));
    target.last_updated = new Date().toISOString();
    await saveLocalLists(existing);
    return target;
  }
  return request(`/lists/${id}/refresh`, { method: "POST" });
}

function filterSlice(
  items: any[],
  params: { category?: string; search?: string; limit?: number; offset?: number }
): any[] {
  let out = items;
  if (params.category) {
    out = out.filter((x) => String(x.category_id) === String(params.category));
  }
  if (params.search) {
    const q = params.search.toLowerCase();
    out = out.filter((x) => String(x.name || "").toLowerCase().includes(q));
  }
  const offset = params.offset || 0;
  return params.limit && params.limit > 0
    ? out.slice(offset, offset + params.limit)
    : offset > 0
    ? out.slice(offset)
    : out;
}

export async function getLiveCategories(listId: string): Promise<Category[]> {
  if (!BASE_URL || listId.startsWith("local_")) {
    return (await getLocalParsed(listId))?.liveCategories || [];
  }
  return request(`/lists/${listId}/live-categories`);
}

export async function getLiveStreams(
  listId: string,
  params: { category?: string; search?: string; limit?: number; offset?: number } = {}
): Promise<any[]> {
  if (!BASE_URL || listId.startsWith("local_")) {
    const items = (await getLocalParsed(listId))?.liveStreams || [];
    return filterSlice(items, params);
  }
  const qs = new URLSearchParams();
  if (params.category) qs.set("category", params.category);
  if (params.search) qs.set("search", params.search);
  if (params.limit != null) qs.set("limit", String(params.limit));
  if (params.offset != null) qs.set("offset", String(params.offset));
  return request(`/lists/${listId}/live-streams?${qs.toString()}`);
}

export async function getVodCategories(listId: string): Promise<Category[]> {
  if (!BASE_URL || listId.startsWith("local_")) {
    return (await getLocalParsed(listId))?.vodCategories || [];
  }
  return request(`/lists/${listId}/vod-categories`);
}

export async function getVodStreams(
  listId: string,
  params: { category?: string; search?: string; limit?: number; offset?: number } = {}
): Promise<any[]> {
  if (!BASE_URL || listId.startsWith("local_")) {
    const items = (await getLocalParsed(listId))?.vodStreams || [];
    return filterSlice(items, params);
  }
  const qs = new URLSearchParams();
  if (params.category) qs.set("category", params.category);
  if (params.search) qs.set("search", params.search);
  if (params.limit != null) qs.set("limit", String(params.limit));
  if (params.offset != null) qs.set("offset", String(params.offset));
  return request(`/lists/${listId}/vod-streams?${qs.toString()}`);
}

export async function getSeriesCategories(listId: string): Promise<Category[]> {
  if (!BASE_URL || listId.startsWith("local_")) {
    return (await getLocalParsed(listId))?.seriesCategories || [];
  }
  return request(`/lists/${listId}/series-categories`);
}

export async function getSeriesStreams(
  listId: string,
  params: { category?: string; search?: string; limit?: number; offset?: number } = {}
): Promise<any[]> {
  if (!BASE_URL || listId.startsWith("local_")) {
    const items = (await getLocalParsed(listId))?.seriesStreams || [];
    return filterSlice(items, params);
  }
  const qs = new URLSearchParams();
  if (params.category) qs.set("category", params.category);
  if (params.search) qs.set("search", params.search);
  if (params.limit != null) qs.set("limit", String(params.limit));
  if (params.offset != null) qs.set("offset", String(params.offset));
  return request(`/lists/${listId}/series-streams?${qs.toString()}`);
}

export async function setActiveListId(id: string | null): Promise<void> {
  if (!id) return AsyncStorage.removeItem(ACTIVE_KEY);
  return AsyncStorage.setItem(ACTIVE_KEY, id);
}

export async function getActiveListId(): Promise<string | null> {
  return AsyncStorage.getItem(ACTIVE_KEY);
}

export async function fetchChannelEPG(
  serverUrl: string,
  username: string,
  pass: string,
  streamId: number | string
) {
  try {
    const cleanUrl = serverUrl.replace(/\/+$/, "");
    const url = `${cleanUrl}/player_api.php?username=${encodeURIComponent(
      username
    )}&password=${encodeURIComponent(pass)}&action=get_short_epg&stream_id=${streamId}&limit=4`;
    const response = await fetch(url);
    const data = await response.json();
    return data.epg_listings || [];
  } catch (error) {
    console.error("Erro ao carregar EPG:", error);
    return [];
  }
}
