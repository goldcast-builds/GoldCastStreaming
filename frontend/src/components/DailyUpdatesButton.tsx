import React, { useState, useCallback, useEffect } from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Modal,
  ActivityIndicator,
  ScrollView,
} from "react-native";
import { Image } from "expo-image";
import Ionicons from "@react-native-vector-icons/ionicons";
import { colors, radius } from "../utils/theme";

const GITHUB_RAW_TEXT_URL =
  "https://raw.githubusercontent.com/SEU_USUARIO/SEU_REPO/main/atualizacoes/texto.txt";

const GITHUB_RAW_IMAGES: [string, string] = [
  "https://raw.githubusercontent.com/SEU_USUARIO/SEU_REPO/main/atualizacoes/imagem1.jpg",
  "https://raw.githubusercontent.com/SEU_USUARIO/SEU_REPO/main/atualizacoes/imagem2.jpg",
];

type ActiveTab = "menu" | "images" | "text";

export function DailyUpdatesButton() {
  const [modalVisible, setModalVisible] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("menu");
  const [updateText, setUpdateText] = useState<string>("");
  const [loadingText, setLoadingText] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);
  const [imgErrors, setImgErrors] = useState<[boolean, boolean]>([false, false]);
  const [zoomImageUri, setZoomImageUri] = useState<string | null>(null);
  const [cacheBust, setCacheBust] = useState<number>(() => Date.now());

  const fetchDailyText = useCallback(async (bust: number) => {
    setLoadingText(true);
    setTextError(null);
    try {
      const separator = GITHUB_RAW_TEXT_URL.includes("?") ? "&" : "?";
      const res = await fetch(`${GITHUB_RAW_TEXT_URL}${separator}t=${bust}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const raw = await res.text();
      setUpdateText(raw.trim() || "Nenhuma atualização de texto publicada hoje.");
    } catch {
      setTextError("Não foi possível carregar o texto do GitHub Raw.");
    } finally {
      setLoadingText(false);
    }
  }, []);

  const handleOpenModal = useCallback(() => {
    const now = Date.now();
    setCacheBust(now);
    setActiveTab("menu");
    setImgErrors([false, false]);
    setZoomImageUri(null);
    setModalVisible(true);
    fetchDailyText(now);
  }, [fetchDailyText]);

  useEffect(() => {
    if (modalVisible && activeTab === "text" && !updateText && !loadingText && !textError) {
      fetchDailyText(cacheBust);
    }
  }, [modalVisible, activeTab, updateText, loadingText, textError, fetchDailyText, cacheBust]);

  const handleCloseModal = useCallback(() => {
    setZoomImageUri(null);
    setModalVisible(false);
  }, []);

  const markImageError = (index: 0 | 1) => {
    setImgErrors((prev) => {
      const next: [boolean, boolean] = [...prev] as [boolean, boolean];
      next[index] = true;
      return next;
    });
  };

  const getImageUri = (index: 0 | 1) => {
    const base = GITHUB_RAW_IMAGES[index];
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}t=${cacheBust}`;
  };

  return (
    <>
      <Pressable
        focusable={true}
        accessible={true}
        onPress={handleOpenModal}
        style={({ pressed, focused }) => [
          styles.triggerBtn,
          (pressed || focused) && styles.triggerBtnFocused,
        ]}
      >
        <View style={styles.triggerLeft}>
          <View style={styles.iconBadge}>
            <Ionicons name="sparkles" size={16} color="#000" />
          </View>
          <View style={styles.triggerTexts}>
            <Text style={styles.triggerTitle} numberOfLines={1}>
              ATUALIZAÇÃO DIÁRIA
            </Text>
            <Text style={styles.triggerSubtitle} numberOfLines={1}>
              FILMES, SÉRIES, CANAIS E JOGOS
            </Text>
          </View>
        </View>

        <View style={styles.triggerRight}>
          <Text style={styles.triggerHint}>VER</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.gold} />
        </View>
      </Pressable>

      <Modal
        visible={modalVisible}
        animationType="fade"
        transparent={true}
        onRequestClose={handleCloseModal}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.modalTitle}>ATUALIZAÇÃO DIÁRIA</Text>
                <Text style={styles.modalSubtitle}>FILMES, SÉRIES, CANAIS E JOGOS</Text>
              </View>

              {activeTab !== "menu" && (
                <Pressable
                  focusable={true}
                  accessible={true}
                  onPress={() => setActiveTab("menu")}
                  style={({ focused }) => [styles.headerActionBtn, focused && styles.btnFocused]}
                >
                  <Ionicons name="arrow-back" size={16} color="#FFF" />
                  <Text style={styles.headerActionText}>Opções</Text>
                </Pressable>
              )}

              <Pressable
                focusable={true}
                accessible={true}
                hasTVPreferredFocus={true}
                onPress={handleCloseModal}
                style={({ focused }) => [styles.closeBtn, focused && styles.btnFocused]}
              >
                <Ionicons name="close" size={18} color="#FFF" />
                <Text style={styles.headerActionText}>Fechar</Text>
              </Pressable>
            </View>

            {activeTab === "menu" && (
              <View style={styles.menuContainer}>
                <Pressable
                  focusable={true}
                  accessible={true}
                  onPress={() => setActiveTab("images")}
                  style={({ pressed, focused }) => [
                    styles.optionCard,
                    (pressed || focused) && styles.optionCardFocused,
                  ]}
                >
                  <View style={styles.optionIconWrap}>
                    <Ionicons name="images" size={28} color="#000" />
                  </View>
                  <Text style={styles.optionTitle}>IMAGEM</Text>
                  <Text style={styles.optionDesc}>Ver as 2 imagens da atualização de hoje</Text>
                </Pressable>

                <Pressable
                  focusable={true}
                  accessible={true}
                  onPress={() => setActiveTab("text")}
                  style={({ pressed, focused }) => [
                    styles.optionCard,
                    (pressed || focused) && styles.optionCardFocused,
                  ]}
                >
                  <View style={styles.optionIconWrap}>
                    <Ionicons name="document-text" size={28} color="#000" />
                  </View>
                  <Text style={styles.optionTitle}>TEXTO</Text>
                  <Text style={styles.optionDesc}>Ler as novidades escritas de hoje</Text>
                </Pressable>
              </View>
            )}

            {activeTab === "images" && (
              <View style={styles.imagesContainer}>
                {([0, 1] as const).map((idx) => {
                  const uri = getImageUri(idx);
                  const failed = imgErrors[idx];
                  return (
                    <Pressable
                      key={`daily-img-${idx}`}
                      focusable={true}
                      accessible={true}
                      onPress={() => !failed && setZoomImageUri(uri)}
                      style={({ focused }) => [
                        styles.imageSlot,
                        focused && styles.imageSlotFocused,
                      ]}
                    >
                      {failed ? (
                        <View style={styles.imageFallback}>
                          <Ionicons name="image-outline" size={28} color={colors.textDim} />
                          <Text style={styles.fallbackText}>Imagem {idx + 1} indisponível</Text>
                        </View>
                      ) : (
                        <Image
                          source={{ uri }}
                          style={styles.imagePreview}
                          contentFit="cover"
                          cachePolicy="reload"
                          onError={() => markImageError(idx)}
                        />
                      )}
                      <View style={styles.imageTag}>
                        <Text style={styles.imageTagText}>IMAGEM {idx + 1}</Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {activeTab === "text" && (
              <ScrollView
                style={styles.textScroll}
                contentContainerStyle={styles.textScrollContent}
                showsVerticalScrollIndicator={true}
              >
                {loadingText ? (
                  <View style={styles.centerBox}>
                    <ActivityIndicator size="large" color={colors.gold} />
                    <Text style={styles.loadingText}>Carregando atualização...</Text>
                  </View>
                ) : textError ? (
                  <View style={styles.centerBox}>
                    <Ionicons name="warning-outline" size={28} color="#EF4444" />
                    <Text style={styles.errorText}>{textError}</Text>
                    <Pressable
                      focusable={true}
                      onPress={() => {
                        const nextBust = Date.now();
                        setCacheBust(nextBust);
                        fetchDailyText(nextBust);
                      }}
                      style={({ focused }) => [styles.retryBtn, focused && styles.btnFocused]}
                    >
                      <Text style={styles.retryBtnText}>Tentar novamente</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Text style={styles.dailyTextBody}>{updateText}</Text>
                )}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      <Modal
        visible={!!zoomImageUri}
        animationType="fade"
        transparent={true}
        onRequestClose={() => setZoomImageUri(null)}
      >
        <View style={styles.zoomOverlay}>
          <Pressable
            focusable={true}
            hasTVPreferredFocus={true}
            onPress={() => setZoomImageUri(null)}
            style={({ focused }) => [styles.zoomCloseBtn, focused && styles.btnFocused]}
          >
            <Ionicons name="close" size={20} color="#FFF" />
            <Text style={styles.headerActionText}>Fechar imagem</Text>
          </Pressable>
          {zoomImageUri ? (
            <Image
              source={{ uri: zoomImageUri }}
              style={styles.zoomImage}
              contentFit="contain"
              cachePolicy="reload"
            />
          ) : null}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  triggerBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#152E3B",
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 6,
    borderWidth: 1.5,
    borderColor: "rgba(233, 196, 106, 0.45)",
  },
  triggerBtnFocused: {
    borderColor: "#FFD700",
    borderWidth: 2.5,
    backgroundColor: "#1D3E50",
  },
  triggerLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    flex: 1,
  },
  iconBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  triggerTexts: {
    flex: 1,
    gap: 1,
  },
  triggerTitle: {
    color: colors.gold,
    fontSize: 12.5,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  triggerSubtitle: {
    color: "#E5E7EB",
    fontSize: 10,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  triggerRight: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  triggerHint: {
    color: colors.gold,
    fontSize: 11,
    fontWeight: "800",
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.9)",
    justifyContent: "center",
    alignItems: "center",
    padding: 18,
  },
  modalBox: {
    width: "92%",
    maxWidth: 820,
    maxHeight: "86%",
    backgroundColor: "#11161F",
    borderRadius: 14,
    overflow: "hidden",
    borderWidth: 2,
    borderColor: colors.gold,
  },
  modalHeader: {
    backgroundColor: "#0B0E14",
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: "rgba(255,255,255,0.08)",
  },
  modalTitle: {
    color: colors.gold,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0.6,
  },
  modalSubtitle: {
    color: "#D1D5DB",
    fontSize: 10.5,
    fontWeight: "700",
    letterSpacing: 0.4,
  },
  headerActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#1F2937",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  closeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#1F2937",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  btnFocused: {
    borderColor: "#FFD700",
    backgroundColor: "#374151",
  },
  headerActionText: {
    color: "#FFF",
    fontSize: 11.5,
    fontWeight: "800",
  },
  menuContainer: {
    flexDirection: "row",
    gap: 16,
    padding: 20,
    justifyContent: "center",
  },
  optionCard: {
    flex: 1,
    backgroundColor: "#17202E",
    borderRadius: radius.md,
    padding: 20,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 2,
    borderColor: "rgba(233, 196, 106, 0.35)",
  },
  optionCardFocused: {
    borderColor: "#FFD700",
    backgroundColor: "#202D40",
    transform: [{ scale: 1.02 }],
  },
  optionIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.gold,
    alignItems: "center",
    justifyContent: "center",
  },
  optionTitle: {
    color: colors.gold,
    fontSize: 14,
    fontWeight: "900",
    letterSpacing: 0.8,
  },
  optionDesc: {
    color: "#D1D5DB",
    fontSize: 11.5,
    textAlign: "center",
  },
  imagesContainer: {
    flexDirection: "row",
    gap: 14,
    padding: 16,
  },
  imageSlot: {
    flex: 1,
    height: 240,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#0B0E14",
    borderWidth: 2,
    borderColor: "rgba(233, 196, 106, 0.35)",
    position: "relative",
  },
  imageSlotFocused: {
    borderColor: "#FFD700",
    borderWidth: 3,
  },
  imagePreview: {
    width: "100%",
    height: "100%",
  },
  imageFallback: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    padding: 12,
  },
  fallbackText: {
    color: colors.textDim,
    fontSize: 11.5,
    textAlign: "center",
  },
  imageTag: {
    position: "absolute",
    bottom: 8,
    left: 8,
    backgroundColor: "rgba(0,0,0,0.8)",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  imageTagText: {
    color: colors.gold,
    fontSize: 10,
    fontWeight: "900",
  },
  textScroll: {
    maxHeight: 340,
  },
  textScrollContent: {
    padding: 18,
  },
  dailyTextBody: {
    color: "#F3F4F6",
    fontSize: 13.5,
    lineHeight: 21,
  },
  centerBox: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 30,
    gap: 10,
  },
  loadingText: {
    color: colors.gold,
    fontSize: 12.5,
    fontWeight: "700",
  },
  errorText: {
    color: "#FCA5A5",
    fontSize: 12.5,
    textAlign: "center",
  },
  retryBtn: {
    backgroundColor: colors.gold,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  retryBtnText: {
    color: "#000",
    fontSize: 12,
    fontWeight: "900",
  },
  zoomOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.96)",
    justifyContent: "center",
    alignItems: "center",
    padding: 16,
  },
  zoomCloseBtn: {
    position: "absolute",
    top: 20,
    right: 20,
    zIndex: 20,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#1F2937",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "transparent",
  },
  zoomImage: {
    width: "100%",
    height: "85%",
  },
});
