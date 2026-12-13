import { TrailerPreviewBox } from "../../src/components/TrailerPreviewBox";
import { MovieMetadataPanel } from "../../src/components/MovieMetadataPanel";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Linking,
} from "react-native";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius, spacing } from "../../src/utils/theme";
import { useSession } from "../../src/store/session";
import { movieUrls, xtream } from "../../src/services/xtream";
import { fetchStrictMediaEnrichment, StrictMediaEnrichment } from "../../src/services/tmdb";

function extractYoutubeId(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|v\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match?.[1] ?? null;
}

async function searchYoutubeTrailerId(query: string): Promise<string | null> {
  try {
    const encoded = encodeURIComponent(query);
    const res = await fetch(`https://www.youtube.com/results?search_query=${encoded}`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8",
      },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    return match?.[1] ?? null;
  } catch {
    return null;
  }
}

export default function MovieDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const session = useSession((s) => s.session);
  const base = useSession((s) => s.catalog.vod.find((v) => String(v.stream_id) === String(id)));
  const fav = useSession((s) => s.ud.favorites.vod.includes(String(id)));
  const toggleFav = useSession((s) => s.toggleFav);
  const setQueue = useSession((s) => s.setQueue);
  const progress = useSession((s) => s.ud.progress[`vod:${id}`]);

  const [info, setInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [enrichment, setEnrichment] = useState<StrictMediaEnrichment | null>(null);
  const [selectedScene, setSelectedScene] = useState<string | null>(null);
  const [trailerVideoId, setTrailerVideoId] = useState<string | null>(null);

  useEffect(() => {
    if (!session || !id) return;
    let cancelled = false;
    setLoading(true);
    setEnrichment(null);
    setSelectedScene(null);
    setTrailerVideoId(null);

    xtream
      .vodInfo(session, id)
      .then((d) => {
        if (!cancelled) setInfo(d);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [session?.server, id]);

  const meta = info?.info || {};
  const data = info?.movie_data || {};
  const title = data.name || base?.name || "Filme";
  const poster = meta.movie_image || meta.cover_big || base?.stream_icon;
  const ext = data.container_extension || base?.container_extension;
  const year =
    (meta.releasedate || meta.release_date || base?.year || "").toString().slice(0, 4) || null;

  useEffect(() => {
    if (!info) return;
    let active = true;
    fetchStrictMediaEnrichment("movie", meta, title, year).then((res) => {
      if (active) setEnrichment(res);
    });
    return () => {
      active = false;
    };
  }, [info, meta, title, year]);

  useEffect(() => {
    if (!info) return;
    let active = true;
    const directId = extractYoutubeId(meta.youtube_trailer || meta.trailer);
    if (directId) {
      setTrailerVideoId(directId);
      return () => {
        active = false;
      };
    }

    const query = `${title}${year ? ` ${year}` : ""} trailer oficial`;
    searchYoutubeTrailerId(query).then((foundId) => {
      if (active) setTrailerVideoId(foundId);
    });

    return () => {
      active = false;
    };
  }, [info, meta.youtube_trailer, meta.trailer, title, year]);

  const handleOpenWithoutAds = useCallback(() => {
    if (!trailerVideoId) return;
    const hyphenUrl = `https://www.yout-ube.com/watch?v=${trailerVideoId}`;
    Linking.openURL(hyphenUrl).catch(() => {});
  }, [trailerVideoId]);

  const activeBackdrop = selectedScene || enrichment?.backdropUrl || poster;

  const rows = useMemo(
    () =>
      [
        ["Ano", year],
        ["Gênero", meta.genre || base?.genre],
        ["Duração", meta.duration],
        ["Avaliação", meta.rating ? String(meta.rating) : null],
        ["Direção", meta.director],
        ["Elenco", meta.cast],
      ].filter(([, v]) => !!v) as [string, string][],
    [meta, year, base]
  );

  const play = () => {
    if (!session) return;
    setQueue(
      [
        {
          kind: "vod",
          id: String(id),
          title,
          subtitle: meta.genre || base?.genre,
          logo: poster,
          urls: movieUrls(session, id!, ext),
          progressKey: `vod:${id}`,
          raw: base || { stream_id: Number(id), name: title, stream_icon: poster },
        },
      ],
      0
    );
    router.push("/player");
  };

  const pct = progress && progress.duration > 0 ? progress.position / progress.duration : 0;
  const playLabel = pct > 0.01 && pct < 0.97 ? "CONTINUAR ASSISTINDO" : "ASSISTIR AGORA";

  return (
    <View style={styles.root} testID="movie-details">
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }}>
        <View style={styles.hero}>
          {activeBackdrop ? (
            <Image
              source={{ uri: activeBackdrop }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              blurRadius={selectedScene ? 2 : 9}
              cachePolicy="memory-disk"
            />
          ) : null}
          <LinearGradient colors={["rgba(0,0,0,0.35)", colors.bg]} style={StyleSheet.absoluteFill} />

          {/* PAINEL DE AVALIAÇÕES E TRAILER NO TOPO */}
          <View style={styles.topWidgetsLayer}>
            <MovieMetadataPanel title={title} />
            <TrailerPreviewBox
              title={title}
              year={year}
              mediaType="movie"
              youtubeKey={meta.youtube_trailer || meta.trailer}
              fallbackImage={activeBackdrop || poster}
            />
            {trailerVideoId ? (
              <View style={styles.noAdsBtnWrap}>
                <NoAdsTrailerButton onPress={handleOpenWithoutAds} />
              </View>
            ) : null}
          </View>

          <View style={[styles.heroRow, { paddingTop: Math.max(insets.top + 88, 106) }]}>
            <View style={styles.posterWrap}>
              {poster ? (
                <Image
                  source={{ uri: poster }}
                  style={{ width: "100%", height: "100%" }}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                />
              ) : (
                <Ionicons name="film" size={40} color={colors.textDim} />
              )}
            </View>
            <View style={{ flex: 1, justifyContent: "flex-end", gap: 6, zIndex: 3 }}>
              <Text style={styles.title}>{title}</Text>
              {rows.slice(0, 3).map(([k, v]) => (
                <Text key={k} style={styles.metaLine} numberOfLines={1}>
                  <Text style={styles.metaKey}>{k}: </Text>
                  {v}
                </Text>
              ))}
            </View>
          </View>
        </View>

        <View style={styles.body}>
          {pct > 0.01 && pct < 0.97 && (
            <View style={styles.progressBox} testID="movie-progress">
              <Text style={styles.progressText}>
                Continuar assistindo · {Math.round(pct * 100)}% concluído
              </Text>
              <View style={styles.progTrack}>
                <View style={[styles.progFill, { width: `${pct * 100}%` }]} />
              </View>
            </View>
          )}

          {/* BOTÕES DE AÇÃO */}
          <View style={styles.actionRow}>
            <TVMoviePlayBtn label={playLabel} onPress={play} />
            <TVFavBtn fav={fav} onPress={() => toggleFav("vod", String(id))} />
          </View>

          {loading ? (
            <ActivityIndicator color={colors.gold} style={{ marginTop: spacing.xl }} />
          ) : (
            <>
              {!!meta.plot && (
                <>
                  <Text style={styles.sectionTitle}>Sinopse</Text>
                  <Text style={styles.plot}>{meta.plot}</Text>
                </>
              )}

              {/* CENAS DO FILME */}
              {enrichment?.gallery && enrichment.gallery.length > 0 && (
                <View style={{ gap: 8 }}>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.sectionTitle}>Cenas do Filme</Text>
                    {selectedScene && (
                      <Pressable
                        focusable={true}
                        onPress={() => setSelectedScene(null)}
                        style={styles.resetBgBtn}
                      >
                        <Text style={styles.resetBgText}>Restaurar fundo</Text>
                      </Pressable>
                    )}
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 10, paddingVertical: 4 }}
                  >
                    {enrichment.gallery.map((sceneUrl, idx) => {
                      const isCurrent = selectedScene === sceneUrl;
                      return (
                        <Pressable
                          key={`mv-scene-${idx}`}
                          focusable={true}
                          onFocus={() => setSelectedScene(sceneUrl)}
                          onPress={() => setSelectedScene(sceneUrl)}
                          style={({ focused }) => [
                            styles.sceneCard,
                            isCurrent && styles.sceneCardActive,
                            focused && styles.sceneCardFocused,
                          ]}
                        >
                          <Image
                            source={{ uri: sceneUrl }}
                            style={{ width: "100%", height: "100%" }}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                          />
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              {/* ELENCO VALIDADO */}
              {enrichment?.cast && enrichment.cast.length > 0 && (
                <View style={{ gap: 8 }}>
                  <Text style={styles.sectionTitle}>Elenco</Text>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 12, paddingVertical: 4 }}
                  >
                    {enrichment.cast.map((actor) => (
                      <View key={`actor-${actor.id}`} style={styles.actorCard}>
                        {actor.profileUrl ? (
                          <Image
                            source={{ uri: actor.profileUrl }}
                            style={styles.actorAvatar}
                            contentFit="cover"
                            cachePolicy="memory-disk"
                          />
                        ) : (
                          <View style={[styles.actorAvatar, styles.actorAvatarFallback]}>
                            <Ionicons name="person" size={22} color={colors.textDim} />
                          </View>
                        )}
                        <Text style={styles.actorName} numberOfLines={1}>
                          {actor.name}
                        </Text>
                        {!!actor.character && (
                          <Text style={styles.actorRole} numberOfLines={1}>
                            {actor.character}
                          </Text>
                        )}
                      </View>
                    ))}
                  </ScrollView>
                </View>
              )}

              {rows.length > 0 && (
                <View style={styles.infoCard}>
                  {rows.map(([k, v]) => (
                    <View key={k} style={styles.infoRow}>
                      <Text style={styles.infoKey}>{k}</Text>
                      <Text style={styles.infoVal}>{v}</Text>
                    </View>
                  ))}
                </View>
              )}
              {!meta.plot && rows.length === 0 && (
                <Text style={styles.hint}>
                  Informações adicionais não informadas pelo servidor.
                </Text>
              )}
            </>
          )}
        </View>
      </ScrollView>

      {/* BOTÃO VOLTAR */}
      <TVBackButton onPress={() => router.back()} top={insets.top + 8} />
    </View>
  );
}

function NoAdsTrailerButton({ onPress }: { onPress: () => void }) {
  const [isFocused, setIsFocused] = useState(false);

  return (
    <Pressable
      focusable={true}
      accessible={true}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPress={onPress}
      style={[styles.noAdsBtn, isFocused && styles.noAdsBtnFocused]}
    >
      <Ionicons
        name="open-outline"
        size={14}
        color={isFocused ? "#000000" : colors.gold}
      />
      <Text style={[styles.noAdsBtnText, isFocused && styles.noAdsBtnTextFocused]}>
        Assistir sem propaganda?
      </Text>
    </Pressable>
  );
}

function TVMoviePlayBtn({ label, onPress }: { label: string; onPress: () => void }) {
  const [isFocused, setIsFocused] = useState(false);

  return (
    <Pressable
      focusable={true}
      hasTVPreferredFocus={true}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPress={onPress}
      style={[styles.playBtn, isFocused && styles.playBtnFocused]}
    >
      <Ionicons name="play" size={20} color={isFocused ? "#000000" : colors.onGold} />
      <Text style={[styles.playBtnText, isFocused && { color: "#000000", fontWeight: "900" }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function TVFavBtn({ fav, onPress }: { fav: boolean; onPress: () => void }) {
  const [isFocused, setIsFocused] = useState(false);

  return (
    <Pressable
      focusable={true}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPress={onPress}
      style={[styles.favBtn, fav && styles.favBtnActive, isFocused && styles.favBtnFocused]}
    >
      <Ionicons
        name={fav ? "star" : "star-outline"}
        size={22}
        color={isFocused ? "#000000" : colors.gold}
      />
    </Pressable>
  );
}

function TVBackButton({ onPress, top }: { onPress: () => void; top: number }) {
  const [isFocused, setIsFocused] = useState(false);

  return (
    <Pressable
      focusable={true}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onPress={onPress}
      hitSlop={10}
      style={[styles.backBtn, { top }, isFocused && styles.backBtnFocused]}
    >
      <Ionicons name="chevron-back" size={22} color={isFocused ? "#000000" : colors.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  hero: { minHeight: 320, overflow: "hidden" },
  topWidgetsLayer: { zIndex: 2 },
  noAdsBtnWrap: {
    paddingHorizontal: spacing.lg,
    marginTop: 6,
    alignItems: "flex-end",
  },
  noAdsBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: "rgba(0,0,0,0.72)",
    borderWidth: 1.5,
    borderColor: colors.gold,
  },
  noAdsBtnFocused: {
    backgroundColor: "#FFD700",
    borderColor: "#FFFFFF",
    borderWidth: 2.5,
    transform: [{ scale: 1.05 }],
  },
  noAdsBtnText: {
    color: colors.gold,
    fontSize: 11.5,
    fontWeight: "700",
  },
  noAdsBtnTextFocused: {
    color: "#000000",
    fontWeight: "900",
  },
  heroRow: { flexDirection: "row", gap: spacing.lg, padding: spacing.lg, paddingTop: 106, zIndex: 3 },
  posterWrap: {
    width: 130,
    aspectRatio: 2 / 3,
    borderRadius: radius.md,
    overflow: "hidden",
    backgroundColor: colors.surface2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "rgba(212,175,55,0.4)",
  },
  title: { color: colors.text, fontSize: 22, fontWeight: "700" },
  metaLine: { color: colors.textMuted, fontSize: 13 },
  metaKey: { color: colors.gold, fontWeight: "600" },
  body: { padding: spacing.lg, gap: spacing.md },
  progressBox: { gap: 6 },
  progressText: { color: colors.textMuted, fontSize: 12 },
  progTrack: { height: 4, backgroundColor: colors.surface3, borderRadius: 2 },
  progFill: { height: 4, backgroundColor: colors.gold, borderRadius: 2 },
  actionRow: { flexDirection: "row", gap: spacing.md, alignItems: "center" },
  playBtn: {
    flex: 1,
    height: 52,
    backgroundColor: colors.gold,
    borderRadius: radius.md,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  playBtnFocused: {
    backgroundColor: "#FFD700",
    borderColor: "#FFFFFF",
    borderWidth: 3.5,
    transform: [{ scale: 1.04 }],
    elevation: 16,
    zIndex: 99,
  },
  playBtnText: { color: colors.onGold, fontSize: 14, fontWeight: "800", letterSpacing: 0.5 },
  favBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2,
    borderColor: colors.gold,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  favBtnActive: { backgroundColor: "rgba(229, 169, 59, 0.2)" },
  favBtnFocused: {
    backgroundColor: "#FFD700",
    borderColor: "#FFFFFF",
    borderWidth: 3,
    transform: [{ scale: 1.12 }],
    elevation: 12,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionTitle: {
    color: colors.gold,
    fontSize: 13,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginTop: spacing.xs,
  },
  resetBgBtn: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  resetBgText: { color: colors.textMuted, fontSize: 11, fontWeight: "700" },
  sceneCard: {
    width: 136,
    height: 76,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: colors.surface2,
    borderWidth: 2,
    borderColor: "transparent",
  },
  sceneCardActive: { borderColor: colors.gold },
  sceneCardFocused: {
    borderColor: "#FFD700",
    borderWidth: 3,
    transform: [{ scale: 1.05 }],
  },
  actorCard: { width: 88, alignItems: "center", gap: 4 },
  actorAvatar: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: colors.surface2,
  },
  actorAvatarFallback: { alignItems: "center", justifyContent: "center" },
  actorName: { color: colors.text, fontSize: 11, fontWeight: "700", textAlign: "center" },
  actorRole: { color: colors.textDim, fontSize: 9.5, textAlign: "center" },
  plot: { color: colors.textMuted, fontSize: 14, lineHeight: 21 },
  infoCard: {
    backgroundColor: colors.surface2,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: spacing.md,
    gap: spacing.sm,
  },
  infoRow: { flexDirection: "row", gap: spacing.md },
  infoKey: {
    color: colors.textDim,
    width: 90,
    fontSize: 12,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  infoVal: { color: colors.text, fontSize: 13, flex: 1 },
  hint: { color: colors.textDim, fontSize: 12, fontStyle: "italic" },
  backBtn: {
    position: "absolute",
    left: spacing.md,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(0,0,0,0.65)",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.15)",
  },
  backBtnFocused: {
    backgroundColor: "#FFD700",
    borderColor: "#FFFFFF",
    borderWidth: 3,
    transform: [{ scale: 1.15 }],
    elevation: 14,
    zIndex: 999,
  },
});
