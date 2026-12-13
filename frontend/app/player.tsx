import React, { useEffect, useState, useCallback, useRef, useMemo } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  Platform,
  NativeModules,
  DeviceEventEmitter,
  Modal,
  FlatList,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, useLocalSearchParams } from "expo-router";
import { StatusBar } from "expo-status-bar";
import Ionicons from "@react-native-vector-icons/ionicons";
import { Image } from "expo-image";
import { Logo } from "../src/components/Logo";
import { colors, radius, spacing } from "../src/utils/theme";
import { reportError } from "../src/utils/logger";
import { useSession, PlayItem } from "../src/store/session";

const STREAM_SEGMENTS = ["/live/", "/movie/", "/series/", "/timeshift/"];

interface EpgProgramItem {
  id: string;
  title: string;
  description: string;
  startLabel: string;
  endLabel: string;
  isNow: boolean;
}

function getSessionCreds(sessionObj: any) {
  const server = String(sessionObj?.server || sessionObj?.url || "").trim().replace(/\/+$/, "");
  const username = String(
    sessionObj?.user || sessionObj?.username || sessionObj?.userInfo?.username || ""
  ).trim();
  const password = String(
    sessionObj?.pass || sessionObj?.password || sessionObj?.userInfo?.password || ""
  ).trim();
  return { server, username, password };
}

function decodeMaybeBase64(raw: unknown): string {
  const str = String(raw ?? "").trim();
  if (!str) return "";
  if (/^[A-Za-z0-9+/=]{8,}$/.test(str) && str.length % 4 === 0) {
    try {
      if (typeof atob === "function") {
        const binary = atob(str);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        if (typeof TextDecoder === "function") {
          const decoded = new TextDecoder("utf-8", { fatal: false }).decode(bytes).trim();
          if (decoded && !/[\u0000-\u0008\u000E-\u001F]/.test(decoded)) {
            return decoded;
          }
        }
      }
    } catch {
      // Se não for Base64 válido, devolve original
    }
  }
  return str;
}

function parseEpgDate(raw: unknown, fallbackTs?: unknown): Date | null {
  const tsNum = Number(fallbackTs);
  if (!Number.isNaN(tsNum) && tsNum > 100000000) {
    const ms = tsNum > 1e12 ? tsNum : tsNum * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) return d;
  }

  const s = String(raw ?? "").trim();
  if (!s) return null;

  if (/^\d{10,13}$/.test(s)) {
    const n = Number(s);
    const d = new Date(n > 1e12 ? n : n * 1000);
    if (!Number.isNaN(d.getTime())) return d;
  }

  const normalized = s.includes("T") ? s : s.replace(" ", "T");
  const d = new Date(normalized);
  if (!Number.isNaN(d.getTime())) return d;

  return null;
}

function formatTimeHHMM(date: Date | null, fallbackRaw?: unknown): string {
  if (date && !Number.isNaN(date.getTime())) {
    const hh = String(date.getHours()).padStart(2, "0");
    const mm = String(date.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }
  const match = String(fallbackRaw ?? "").match(/(\d{2}:\d{2})/);
  return match ? match[1] : "--:--";
}

function normalizeEpgListings(payload: any): EpgProgramItem[] {
  const rawList = Array.isArray(payload?.epg_listings)
    ? payload.epg_listings
    : Array.isArray(payload)
    ? payload
    : [];

  const nowMs = Date.now();

  return rawList
    .map((entry: any, idx: number) => {
      const title = decodeMaybeBase64(entry?.title) || "Programa sem título";
      const description = decodeMaybeBase64(entry?.description);

      const startDate = parseEpgDate(entry?.start, entry?.start_timestamp);
      const stopDate = parseEpgDate(entry?.end ?? entry?.stop, entry?.stop_timestamp);

      const startMs = startDate ? startDate.getTime() : 0;
      const stopMs = stopDate ? stopDate.getTime() : 0;

      const isNow =
        entry?.now_playing === 1 ||
        entry?.now_playing === true ||
        (startMs > 0 && stopMs > 0 && nowMs >= startMs && nowMs <= stopMs);

      return {
        id: String(entry?.id ?? `${startMs || idx}-${idx}`),
        title,
        description,
        startLabel: formatTimeHHMM(startDate, entry?.start),
        endLabel: formatTimeHHMM(stopDate, entry?.end ?? entry?.stop),
        isNow,
      };
    })
    .filter((item) => !!item.title);
}

function normalizeUrlForSession(rawUrl: string, sessionObj: any): string {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return "";

  const { server, username, password } = getSessionCreds(sessionObj);
  let finalUrl = trimmed;

  if (server && username && password) {
    try {
      const parsed = new URL(trimmed);
      const matchedPrefix = STREAM_SEGMENTS.find((p) => parsed.pathname.includes(p));
      if (matchedPrefix) {
        const tail = parsed.pathname.substring(parsed.pathname.indexOf(matchedPrefix));
        const parts = tail.split("/").filter(Boolean);
        if (parts.length >= 4) {
          const folder = parts[0];
          const filePart = parts.slice(3).join("/");
          finalUrl = `${server}/${folder}/${encodeURIComponent(username)}/${encodeURIComponent(
            password
          )}/${filePart}${parsed.search}`;
        }
      }
    } catch {
      // Mantém a URL original se não for possível parsear
    }
  }

  if (finalUrl.toLowerCase().startsWith("https://")) {
    finalUrl = "http://" + finalUrl.substring(8);
  }

  return finalUrl;
}

function buildStreamUrl(
  sessionObj: any,
  streamId: string | number,
  streamType: string
): string {
  const { server, username, password } = getSessionCreds(sessionObj);
  if (!server || !username || !password || !streamId) return "";

  let typeFolder = "live";
  let extension = "ts";
  const normalizedType = String(streamType || "live").toLowerCase();

  if (normalizedType.includes("movie") || normalizedType.includes("vod")) {
    typeFolder = "movie";
    extension = "mp4";
  } else if (normalizedType.includes("series")) {
    typeFolder = "series";
    extension = "mp4";
  }

  let url = `${server}/${typeFolder}/${encodeURIComponent(username)}/${encodeURIComponent(
    password
  )}/${encodeURIComponent(String(streamId))}.${extension}`;

  if (url.toLowerCase().startsWith("https://")) {
    url = "http://" + url.substring(8);
  }

  return url;
}

export default function PlayerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const rawParams = useLocalSearchParams<Record<string, any>>();

  const queue = useSession((s: any) => s.queue || []) as PlayItem[];
  const queueIndex = useSession((s: any) => s.queueIndex ?? s.currentIndex ?? s.index ?? 0);
  const setQueue = useSession((s: any) => s.setQueue);
  const session = useSession((s: any) => s.session || s);
  const catalog = useSession((s: any) => s.catalog);
  const ud = useSession((s: any) => s.ud);
  const saveProgress = useSession((s: any) => s.saveProgress);
  const removeProgress = useSession((s: any) => s.removeProgress);
  const addRecent = useSession((s: any) => s.addRecent);

  const [channelPickerVisible, setChannelPickerVisible] = useState(false);
  const [epgModalVisible, setEpgModalVisible] = useState(false);
  const [epgList, setEpgList] = useState<EpgProgramItem[]>([]);
  const [epgLoading, setEpgLoading] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [urlIndex, setUrlIndex] = useState(0);

  const lastLaunchKeyRef = useRef<string>("");

  const liveChannelsList = useMemo(() => {
    const rawList = catalog?.live || catalog?.channels || [];
    return Array.isArray(rawList) ? rawList : [];
  }, [catalog]);

  const activePlayItem = useMemo(() => {
    if (Array.isArray(queue) && queue.length > 0 && queueIndex >= 0 && queueIndex < queue.length) {
      return queue[queueIndex];
    }
    return null;
  }, [queue, queueIndex]);

  const title = useMemo(() => {
    return (
      rawParams.title ||
      rawParams.name ||
      rawParams.stream_name ||
      activePlayItem?.title ||
      "Transmissão GoldCast"
    );
  }, [rawParams, activePlayItem]);

  const streamType = useMemo(() => {
    return String(
      rawParams.type ||
        rawParams.stream_type ||
        rawParams.kind ||
        activePlayItem?.kind ||
        "live"
    ).toLowerCase();
  }, [rawParams, activePlayItem]);

  const isLive = streamType === "live";

  const streamId = useMemo(() => {
    return (
      rawParams.stream_id ||
      rawParams.streamId ||
      rawParams.id ||
      activePlayItem?.streamId ||
      activePlayItem?.id ||
      ""
    );
  }, [rawParams, activePlayItem]);

  const loadChannelEpg = useCallback(async () => {
    if (!isLive || !streamId) {
      setEpgList([]);
      return;
    }

    const { server, username, password } = getSessionCreds(session);
    if (!server || !username || !password) {
      setEpgList([]);
      return;
    }

    setEpgLoading(true);
    try {
      const endpoint = `${server}/player_api.php?username=${encodeURIComponent(
        username
      )}&password=${encodeURIComponent(password)}&action=get_short_epg&stream_id=${encodeURIComponent(
        String(streamId)
      )}&limit=12`;

      const res = await fetch(endpoint);
      if (!res.ok) {
        setEpgList([]);
        return;
      }
      const data = await res.json();
      setEpgList(normalizeEpgListings(data));
    } catch {
      setEpgList([]);
    } finally {
      setEpgLoading(false);
    }
  }, [isLive, streamId, session]);

  useEffect(() => {
    setEpgList([]);
    if (isLive && streamId) {
      loadChannelEpg();
    }
  }, [isLive, streamId, loadChannelEpg]);

  const currentProgram = useMemo(() => {
    if (epgList.length === 0) return null;
    return epgList.find((p) => p.isNow) || epgList[0];
  }, [epgList]);

  const progressKey = useMemo(() => {
    if (activePlayItem?.progressKey) return activePlayItem.progressKey;
    if (streamId && !isLive) {
      return `${streamType}_${streamId}`;
    }
    return "";
  }, [activePlayItem, streamId, streamType, isLive]);

  const savedProgress = useMemo(() => {
    if (!progressKey || isLive) return null;
    const allProgress = ud?.progress || {};
    return allProgress[progressKey] || (streamId ? allProgress[String(streamId)] : null) || null;
  }, [progressKey, streamId, isLive, ud]);

  const startPositionMs = useMemo(() => {
    if (isLive) return 0;

    const paramResumeSec = Number(rawParams?.resumeSec || rawParams?.resume || 0);
    if (paramResumeSec > 10) {
      return Math.round(paramResumeSec * 1000);
    }

    if (!savedProgress) return 0;
    const pos = Number(savedProgress.position) || 0;
    const dur = Number(savedProgress.duration) || 0;

    if (dur > 0 && pos / dur >= 0.95) return 0;
    if (pos < 10) return 0;

    return pos > 100000 ? pos : Math.round(pos * 1000);
  }, [savedProgress, isLive, rawParams]);

  const candidateUrls = useMemo(() => {
    const list: string[] = [];

    if (Array.isArray(activePlayItem?.urls)) {
      for (const u of activePlayItem.urls) {
        const norm = normalizeUrlForSession(u, session);
        if (norm && !list.includes(norm)) list.push(norm);
      }
    }

    const directUrl =
      rawParams.url ||
      rawParams.streamUrl ||
      rawParams.stream_url ||
      rawParams.uri ||
      rawParams.videoUrl ||
      rawParams.link;

    if (directUrl) {
      const normDirect = normalizeUrlForSession(String(directUrl), session);
      if (normDirect && !list.includes(normDirect)) list.push(normDirect);
    }

    const builtUrl = buildStreamUrl(session, streamId, streamType);
    if (builtUrl && !list.includes(builtUrl)) {
      list.push(builtUrl);
    }

    return list;
  }, [activePlayItem, rawParams, session, streamId, streamType]);

  useEffect(() => {
    setUrlIndex(0);
    setErrorMsg(null);
  }, [streamId, title, candidateUrls]);

  const streamUrl = candidateUrls[urlIndex] || "";

  const currentLiveIndex = useMemo(() => {
    if (!isLive || liveChannelsList.length === 0 || !streamId) return -1;
    return liveChannelsList.findIndex(
      (c: any) => String(c?.stream_id || c?.id || "") === String(streamId)
    );
  }, [isLive, liveChannelsList, streamId]);

  const switchToLiveChannel = useCallback(
    (channelItem: any) => {
      if (!channelItem) return;
      const chId = String(channelItem?.stream_id || channelItem?.id || "");
      const chName = channelItem?.name || channelItem?.title || "Canal ao Vivo";
      const chLogo = channelItem?.stream_icon || "";
      const url = buildStreamUrl(session, chId, "live");

      if (!url) {
        setErrorMsg("Não foi possível gerar a URL deste canal.");
        return;
      }

      const nextPlayItem: PlayItem = {
        kind: "live" as any,
        id: chId,
        title: chName,
        subtitle: "Canal ao Vivo",
        logo: chLogo,
        urls: [url],
        raw: channelItem,
      };

      setChannelPickerVisible(false);
      setEpgModalVisible(false);
      setEpgList([]);
      setErrorMsg(null);
      setUrlIndex(0);
      lastLaunchKeyRef.current = "";

      if (typeof setQueue === "function") {
        setQueue([nextPlayItem], 0);
      }

      router.replace({
        pathname: "/player",
        params: {
          title: chName,
          type: "live",
          stream_id: chId,
          url,
          logo: chLogo,
        },
      });
    },
    [session, setQueue, router]
  );

  const handleStepChannel = useCallback(
    (delta: -1 | 1) => {
      if (!isLive || liveChannelsList.length === 0) return;
      const baseIdx = currentLiveIndex >= 0 ? currentLiveIndex : 0;
      const nextIdx = (baseIdx + delta + liveChannelsList.length) % liveChannelsList.length;
      switchToLiveChannel(liveChannelsList[nextIdx]);
    },
    [isLive, liveChannelsList, currentLiveIndex, switchToLiveChannel]
  );

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(
      "onPlayerProgress",
      (data: {
        progressKey: string;
        position: number;
        duration: number;
        streamType: string;
      }) => {
        if (!data || !data.progressKey || data.streamType === "live") return;

        const posSec = Math.round(Number(data.position) || 0);
        const durSec = Math.round(Number(data.duration) || 0);

        if (durSec > 0 && posSec > 10) {
          const ratio = posSec / durSec;
          if (ratio >= 0.95) {
            if (typeof removeProgress === "function") {
              removeProgress(data.progressKey);
            }
          } else if (typeof saveProgress === "function") {
            const itemToSave: PlayItem = activePlayItem || {
              kind: (data.streamType as any) || "vod",
              id: String(streamId),
              title: String(title),
              urls: streamUrl ? [streamUrl] : [],
              progressKey: data.progressKey,
              logo: rawParams.logo || rawParams.stream_icon,
            };

            saveProgress(data.progressKey, {
              position: posSec,
              duration: durSec,
              title: String(title),
              logo: activePlayItem?.logo || rawParams.logo || rawParams.stream_icon,
              item: itemToSave,
            });
          }
        }
      }
    );

    return () => {
      sub.remove();
    };
  }, [activePlayItem, saveProgress, removeProgress, streamId, title, streamUrl, rawParams]);

  const abrirNoJustPlayer = useCallback(async () => {
    if (!streamUrl) {
      setErrorMsg("Nenhum endereço de vídeo foi detectado na fila de reprodução.");
      return;
    }

    setLaunching(true);
    setErrorMsg(null);

    try {
      if (
        Platform.OS === "android" &&
        NativeModules.JustPlayer &&
        typeof NativeModules.JustPlayer.play === "function"
      ) {
        if ((activePlayItem || streamId) && typeof addRecent === "function") {
          addRecent(
            (streamType as any) || "live",
            activePlayItem || { id: streamId, title, urls: [streamUrl] }
          );
        }

        NativeModules.JustPlayer.play(
          streamUrl,
          String(title),
          startPositionMs,
          progressKey,
          streamType
        );
        return;
      }

      throw new Error("Módulo nativo Just Player não encontrado no pacote atual.");
    } catch (err: any) {
      if (urlIndex + 1 < candidateUrls.length) {
        setUrlIndex((prev) => prev + 1);
        return;
      }
      const msg = err?.message || "Falha ao abrir o reprodutor.";
      setErrorMsg(msg);
      reportError("just_player_launch_error", err, `URL: ${streamUrl} | Title: ${title}`);
    } finally {
      setLaunching(false);
    }
  }, [
    streamUrl,
    streamId,
    title,
    startPositionMs,
    progressKey,
    streamType,
    activePlayItem,
    addRecent,
    urlIndex,
    candidateUrls.length,
  ]);

  useEffect(() => {
    if (!streamUrl) return;
    const launchKey = `${streamId || title}::${streamUrl}`;
    if (lastLaunchKeyRef.current === launchKey) return;
    lastLaunchKeyRef.current = launchKey;

    const timer = setTimeout(() => {
      abrirNoJustPlayer();
    }, 300);

    return () => clearTimeout(timer);
  }, [streamUrl, streamId, title, abrirNoJustPlayer]);

  const handleRetryManual = useCallback(() => {
    lastLaunchKeyRef.current = "";
    abrirNoJustPlayer();
  }, [abrirNoJustPlayer]);

  return (
    <View style={[styles.root, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <StatusBar hidden={true} translucent={true} />

      <View style={styles.header}>
        <Pressable
          focusable={true}
          accessible={true}
          style={({ focused }) => [styles.backBtn, focused && styles.cardFocused]}
          onPress={() => router.back()}
        >
          <Ionicons name="arrow-back" size={24} color={colors.gold} />
          <Text style={styles.backBtnText}>Voltar</Text>
        </Pressable>

        {isLive && (
          <View style={styles.zappingHeaderGroup}>
            {liveChannelsList.length > 0 && (
              <Pressable
                focusable={true}
                accessible={true}
                style={({ focused }) => [styles.zappingBtn, focused && styles.cardFocused]}
                onPress={() => handleStepChannel(-1)}
              >
                <Ionicons name="chevron-back" size={18} color="#FFF" />
                <Text style={styles.zappingBtnText}>Anterior</Text>
              </Pressable>
            )}

            <Pressable
              focusable={true}
              accessible={true}
              style={({ focused }) => [styles.zappingBtnGold, focused && styles.cardFocused]}
              onPress={() => {
                if (epgList.length === 0 && !epgLoading) loadChannelEpg();
                setEpgModalVisible(true);
              }}
            >
              <Ionicons name="calendar-outline" size={16} color="#000" />
              <Text style={styles.zappingBtnGoldText}>EPG</Text>
            </Pressable>

            {liveChannelsList.length > 0 && (
              <>
                <Pressable
                  focusable={true}
                  accessible={true}
                  style={({ focused }) => [styles.zappingBtn, focused && styles.cardFocused]}
                  onPress={() => setChannelPickerVisible(true)}
                >
                  <Ionicons name="list" size={16} color="#FFF" />
                  <Text style={styles.zappingBtnText}>Canais</Text>
                </Pressable>

                <Pressable
                  focusable={true}
                  accessible={true}
                  style={({ focused }) => [styles.zappingBtn, focused && styles.cardFocused]}
                  onPress={() => handleStepChannel(1)}
                >
                  <Text style={styles.zappingBtnText}>Próximo</Text>
                  <Ionicons name="chevron-forward" size={18} color="#FFF" />
                </Pressable>
              </>
            )}
          </View>
        )}
      </View>

      <View style={styles.content}>
        <View style={styles.logoWrap}>
          <Logo size={110} />
        </View>

        <View style={styles.badge}>
          <Ionicons name="play-circle" size={16} color={colors.gold} />
          <Text style={styles.badgeText}>JUST PLAYER NATIVO (MEDIA3)</Text>
        </View>

        <Text style={styles.title} numberOfLines={2}>
          {title}
        </Text>

        {isLive && (
          <View style={styles.epgSummaryBox}>
            <View style={styles.epgSummaryHeader}>
              <Ionicons name="radio-outline" size={15} color={colors.gold} />
              <Text style={styles.epgSummaryLabel}>
                {epgLoading ? "A carregar grade (EPG)..." : "PROGRAMAÇÃO DO CANAL"}
              </Text>
            </View>
            {currentProgram ? (
              <Text style={styles.epgSummaryProgram} numberOfLines={2}>
                {currentProgram.startLabel} - {currentProgram.endLabel} · {currentProgram.title}
              </Text>
            ) : (
              <Text style={styles.epgSummaryEmpty}>
                {epgLoading
                  ? "A consultar horários..."
                  : "Sem grade disponível no momento para este canal."}
              </Text>
            )}
          </View>
        )}

        <Text style={styles.subtitle}>
          A transmissão está a ser processada com aceleração de hardware nativa e sincronização de histórico ativa.
        </Text>

        {errorMsg ? (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={20} color={colors.error} />
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : (
          <View style={styles.statusBox}>
            {launching ? (
              <ActivityIndicator color={colors.gold} size="small" />
            ) : (
              <Ionicons name="tv-outline" size={20} color={colors.gold} />
            )}
            <Text style={styles.statusText}>
              {launching ? "A abrir reprodutor..." : "Janela de reprodução ativa"}
            </Text>
          </View>
        )}

        <View style={styles.actions}>
          <Pressable
            focusable={true}
            accessible={true}
            hasTVPreferredFocus={true}
            disabled={launching}
            style={({ focused }) => [
              styles.primaryActionBtn,
              focused && styles.cardFocused,
              launching && { opacity: 0.7 },
            ]}
            onPress={handleRetryManual}
          >
            {launching ? (
              <ActivityIndicator color="#000" size="small" />
            ) : (
              <Ionicons name="play" size={18} color="#000" />
            )}
            <Text style={styles.primaryActionText}>
              {launching ? "A CONECTAR..." : "REPRODUZIR NOVAMENTE"}
            </Text>
          </Pressable>

          <Pressable
            focusable={true}
            accessible={true}
            style={({ focused }) => [styles.exitBtn, focused && styles.cardFocused]}
            onPress={() => router.back()}
          >
            <Ionicons name="close-circle-outline" size={18} color="#8E929C" />
            <Text style={styles.exitBtnText}>Sair e Voltar ao Catálogo</Text>
          </Pressable>
        </View>
      </View>

      {/* MODAL DA GRADE EPG */}
      <Modal
        visible={epgModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setEpgModalVisible(false)}
      >
        <View style={styles.pickerOverlay}>
          <View style={styles.pickerCard}>
            <View style={styles.pickerHeader}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.pickerTitle}>Grade de Programação (EPG)</Text>
                <Text style={styles.epgChannelSub} numberOfLines={1}>
                  {title}
                </Text>
              </View>
              <Pressable
                focusable={true}
                accessible={true}
                onPress={() => setEpgModalVisible(false)}
                style={({ focused }) => [styles.pickerClose, focused && styles.cardFocused]}
              >
                <Ionicons name="close" size={20} color="#FFF" />
              </Pressable>
            </View>

            {epgLoading ? (
              <ActivityIndicator color={colors.gold} style={{ marginVertical: 24 }} />
            ) : epgList.length === 0 ? (
              <Text style={styles.epgModalEmpty}>
                Nenhuma programação encontrada para este canal.
              </Text>
            ) : (
              <FlatList
                data={epgList}
                keyExtractor={(item) => item.id}
                showsVerticalScrollIndicator={false}
                removeClippedSubviews={false}
                renderItem={({ item }) => (
                  <View style={[styles.epgRow, item.isNow && styles.epgRowNow]}>
                    <View style={styles.epgTimeCol}>
                      <Text style={styles.epgTimeText}>
                        {item.startLabel} - {item.endLabel}
                      </Text>
                      {item.isNow && <Text style={styles.epgNowBadge}>AGORA</Text>}
                    </View>
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={styles.epgProgTitle} numberOfLines={2}>
                        {item.title}
                      </Text>
                      {!!item.description && (
                        <Text style={styles.epgProgDesc} numberOfLines={3}>
                          {item.description}
                        </Text>
                      )}
                    </View>
                  </View>
                )}
              />
            )}
          </View>
        </View>
      </Modal>

      {/* MODAL DE TROCA RÁPIDA DE CANAL */}
      <Modal
        visible={channelPickerVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setChannelPickerVisible(false)}
      >
        <View style={styles.pickerOverlay}>
          <View style={styles.pickerCard}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>Troca Rápida de Canal</Text>
              <Pressable
                focusable={true}
                accessible={true}
                onPress={() => setChannelPickerVisible(false)}
                style={({ focused }) => [styles.pickerClose, focused && styles.cardFocused]}
              >
                <Ionicons name="close" size={20} color="#FFF" />
              </Pressable>
            </View>

            <FlatList
              data={liveChannelsList.slice(0, 120)}
              keyExtractor={(item: any, idx) => `qp-${item?.stream_id || item?.id || idx}-${idx}`}
              showsVerticalScrollIndicator={false}
              removeClippedSubviews={false}
              renderItem={({ item }: { item: any }) => {
                const chId = String(item?.stream_id || item?.id || "");
                const chName = item?.name || item?.title || "Canal";
                const chLogo = item?.stream_icon || "";
                const isCurrent = String(chId) === String(streamId);

                return (
                  <Pressable
                    focusable={true}
                    accessible={true}
                    onPress={() => switchToLiveChannel(item)}
                    style={({ focused }) => [
                      styles.pickerRow,
                      isCurrent && styles.pickerRowActive,
                      focused && styles.cardFocused,
                    ]}
                  >
                    {chLogo ? (
                      <Image
                        source={{ uri: chLogo }}
                        style={styles.pickerLogo}
                        contentFit="contain"
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <Ionicons name="tv-outline" size={20} color={colors.gold} />
                    )}
                    <Text style={styles.pickerRowText} numberOfLines={1}>
                      {chName}
                    </Text>
                    {isCurrent && <Ionicons name="radio" size={16} color={colors.gold} />}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#07080A",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    gap: 12,
    flexWrap: "wrap",
  },
  backBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: "rgba(229, 169, 59, 0.08)",
    borderWidth: 2,
    borderColor: "transparent",
  },
  backBtnText: {
    color: colors.gold,
    fontSize: 14,
    fontWeight: "700",
  },
  zappingHeaderGroup: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  zappingBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingVertical: 7,
    paddingHorizontal: 11,
    borderRadius: radius.sm,
    backgroundColor: "rgba(255,255,255,0.08)",
    borderWidth: 2,
    borderColor: "transparent",
  },
  zappingBtnText: {
    color: "#FFF",
    fontSize: 12.5,
    fontWeight: "700",
  },
  zappingBtnGold: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: colors.gold,
    borderWidth: 2,
    borderColor: "transparent",
  },
  zappingBtnGoldText: {
    color: "#000",
    fontSize: 12.5,
    fontWeight: "900",
  },
  content: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
    maxWidth: 480,
    width: "100%",
    alignSelf: "center",
  },
  logoWrap: {
    marginBottom: spacing.md,
  },
  badge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(229, 169, 59, 0.15)",
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: "rgba(229, 169, 59, 0.3)",
  },
  badgeText: {
    color: colors.gold,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  title: {
    color: "#FFF",
    fontSize: 22,
    fontWeight: "800",
    textAlign: "center",
    marginBottom: 8,
  },
  epgSummaryBox: {
    width: "100%",
    backgroundColor: "#121622",
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(229, 169, 59, 0.28)",
    padding: 12,
    marginBottom: spacing.md,
    gap: 4,
  },
  epgSummaryHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  epgSummaryLabel: {
    color: colors.gold,
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.6,
  },
  epgSummaryProgram: {
    color: "#F3F4F6",
    fontSize: 12.5,
    fontWeight: "700",
  },
  epgSummaryEmpty: {
    color: "#8E929C",
    fontSize: 12,
  },
  subtitle: {
    color: "#8E929C",
    fontSize: 13,
    textAlign: "center",
    lineHeight: 19,
    marginBottom: spacing.xl,
  },
  statusBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: colors.surface,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(229, 169, 59, 0.2)",
    marginBottom: spacing.xl,
  },
  statusText: {
    color: "#C2C6D1",
    fontSize: 13,
    fontWeight: "600",
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "rgba(244, 67, 54, 0.12)",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: "rgba(244, 67, 54, 0.3)",
    marginBottom: spacing.xl,
  },
  errorText: {
    color: colors.error,
    fontSize: 13,
    flex: 1,
  },
  actions: {
    width: "100%",
    gap: spacing.md,
  },
  primaryActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: colors.gold,
    height: 48,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: "transparent",
  },
  primaryActionText: {
    color: "#000",
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  exitBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 12,
    borderRadius: radius.sm,
    borderWidth: 2,
    borderColor: "transparent",
  },
  exitBtnText: {
    color: "#8E929C",
    fontSize: 13,
    fontWeight: "600",
  },
  cardFocused: {
    borderColor: "#E9C46A",
    borderWidth: 3,
    transform: [{ scale: 1.02 }],
    backgroundColor: "rgba(229, 169, 59, 0.15)",
  },
  pickerOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.85)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  pickerCard: {
    width: "100%",
    maxWidth: 520,
    maxHeight: "82%",
    backgroundColor: "#141722",
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: "rgba(229,169,59,0.4)",
    padding: 16,
    gap: 10,
  },
  pickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  pickerTitle: {
    color: colors.gold,
    fontSize: 15,
    fontWeight: "800",
  },
  epgChannelSub: {
    color: "#9CA3AF",
    fontSize: 12,
  },
  epgModalEmpty: {
    color: "#9CA3AF",
    fontSize: 13,
    textAlign: "center",
    paddingVertical: 20,
  },
  epgRow: {
    flexDirection: "row",
    gap: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: "#1A1E2D",
    marginBottom: 8,
    borderWidth: 1.5,
    borderColor: "transparent",
  },
  epgRowNow: {
    borderColor: colors.gold,
    backgroundColor: "#222638",
  },
  epgTimeCol: {
    width: 96,
    gap: 4,
  },
  epgTimeText: {
    color: "#D1D5DB",
    fontSize: 11.5,
    fontWeight: "700",
  },
  epgNowBadge: {
    alignSelf: "flex-start",
    backgroundColor: colors.gold,
    color: "#000",
    fontSize: 9.5,
    fontWeight: "900",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  epgProgTitle: {
    color: "#FFF",
    fontSize: 13,
    fontWeight: "700",
  },
  epgProgDesc: {
    color: "#9CA3AF",
    fontSize: 11.5,
    lineHeight: 16,
  },
  pickerClose: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#222634",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "transparent",
  },
  pickerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: "#1A1E2D",
    marginBottom: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  pickerRowActive: {
    borderColor: "rgba(229,169,59,0.5)",
  },
  pickerLogo: {
    width: 34,
    height: 24,
  },
  pickerRowText: {
    color: "#FFF",
    fontSize: 13,
    fontWeight: "700",
    flex: 1,
  },
});
