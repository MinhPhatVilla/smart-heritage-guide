import { Text, TextInput } from './Typography';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowUp,
  BookOpen,
  MapPin,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react-native';
import {
  HeritageSite,
  SUPPORTED_LANGUAGES,
  SupportedLanguage,
} from '../types/heritage';
import {
  ChatCitation,
  ChatHistoryMessage,
  getOfflineAiChatFallbackMessage,
  sendAiChatMessage,
} from '../services/aiService';
import { useSheetDragGesture } from '../hooks/useSheetDragGesture';
import { COLORS, RADII, SHADOWS } from '../theme';

export interface AiChatModalProps {
  visible: boolean;
  selectedLanguage: SupportedLanguage;
  onLanguageChange: (lang: SupportedLanguage) => void;
  contextSite?: HeritageSite | null;
  userLocation: [number, number];
  onClose: () => void;
  onOpenSiteById?: (siteId: string) => void;
}

interface ChatBubbleItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: ChatCitation[];
  mode?: 'gemini' | 'fallback' | 'offline';
}

interface AiChatCopy {
  title: string;
  closeA11y: string;
  sendA11y: string;
  typing: string;
  offlineBadge: string;
  sourcesLabel: string;
  placeholder: string;
}

const AI_CHAT_COPY: Record<SupportedLanguage, AiChatCopy> = {
  vi: {
    title: 'Trợ lý DiGo',
    closeA11y: 'Đóng trợ lý DiGo',
    sendA11y: 'Gửi câu hỏi',
    typing: 'Đang trả lời…',
    offlineBadge: 'Ngoại tuyến',
    sourcesLabel: 'Địa điểm liên quan',
    placeholder: 'Hỏi về lịch sử, kiến trúc, vé, ẩm thực…',
  },
  en: {
    title: 'DiGo Guide',
    closeA11y: 'Close DiGo Guide',
    sendA11y: 'Send message',
    typing: 'Thinking…',
    offlineBadge: 'Offline',
    sourcesLabel: 'Related places',
    placeholder: 'Ask about history, tickets, local food…',
  },
  fr: {
    title: 'Guide DiGo',
    closeA11y: 'Fermer Guide DiGo',
    sendA11y: 'Envoyer',
    typing: 'Recherche…',
    offlineBadge: 'Hors ligne',
    sourcesLabel: 'Lieux associés',
    placeholder: 'Histoire, horaires, gastronomie locale…',
  },
  zh: {
    title: 'DiGo 导游',
    closeA11y: '关闭 DiGo 导游',
    sendA11y: '发送',
    typing: '正在回答…',
    offlineBadge: '离线',
    sourcesLabel: '相关景点',
    placeholder: '询问历史、门票、开放时间或周边美食…',
  },
  ja: {
    title: 'DiGo ガイド',
    closeA11y: 'DiGo ガイドを閉じる',
    sendA11y: '送信',
    typing: '回答を作成中…',
    offlineBadge: 'オフライン',
    sourcesLabel: '関連スポット',
    placeholder: '歴史・営業時間・周辺グルメを質問…',
  },
};

function getDefaultQuestions(
  language: SupportedLanguage,
  siteName?: string
): string[] {
  if (siteName) {
    switch (language) {
      case 'en':
        return [
          `What is the story behind ${siteName}?`,
          `Opening hours, tickets & dress code for ${siteName}?`,
          `Best Vietnamese food near ${siteName}?`,
        ];
      case 'fr':
        return [
          `Quelle est l’histoire de ${siteName} ?`,
          `Horaires, tarif et tenue conseillée pour ${siteName} ?`,
          `Où goûter la cuisine vietnamienne près de ${siteName} ?`,
        ];
      case 'zh':
        return [
          `${siteName}背后有哪些历史故事？`,
          `${siteName}的开放时间、门票与参观礼仪？`,
          `${siteName}附近有哪些必吃越南美食？`,
        ];
      case 'ja':
        return [
          `${siteName}の歴史や見どころは？`,
          `${siteName}の開館時間・入場料・服装マナーは？`,
          `${siteName}周辺のおすすめベトナム料理は？`,
        ];
      default:
        return [
          `Điểm nhấn lịch sử & kiến trúc của ${siteName}?`,
          `Giờ mở cửa và giá vé tham quan ${siteName}?`,
          `Quanh ${siteName} có quán ăn nào ngon nhất?`,
        ];
    }
  }
  switch (language) {
    case 'en':
      return [
        'Best 2-hour walking route in District 1?',
        'Must-visit museums & cultural landmarks in Saigon?',
        'Where to try authentic Pho & Banh Mi nearby?',
      ];
    case 'fr':
      return [
        'Meilleur parcours à pied de 2 h dans le 1er arr. ?',
        'Quels musées et monuments incontournables à Saïgon ?',
        'Où déguster un bon Phở ou Bánh mì à proximité ?',
      ];
    case 'zh':
      return [
        '第一郡最推荐的2小时步行路线？',
        '胡志明市必去的博物馆与历史地标？',
        '附近哪里可以吃到正宗河粉和越南法棍？',
      ];
    case 'ja':
      return [
        '1区でおすすめの2時間徒歩ルートは？',
        'ホーチミンで必見の博物館と歴史名所は？',
        '近くで本格的なフォーやバインミーが食べられる店は？',
      ];
    default:
      return [
        'Gần Quận 1 có những di sản nào đáng đi bộ nhất?',
        'Gợi ý quán ngon gần Dinh Độc Lập & Chợ Bến Thành?',
        'Những bảo tàng nổi bật nhất tại TP.HCM?',
      ];
  }
}

function getGreetingMessage(
  language: SupportedLanguage,
  siteName?: string
): string {
  if (siteName) {
    switch (language) {
      case 'en':
        return `Welcome to ${siteName}. Ask me anything about its history, architecture, visitor tips, or nearby Vietnamese food.`;
      case 'fr':
        return `Bienvenue à ${siteName}. Posez-moi vos questions sur son histoire, son architecture, les infos pratiques ou la gastronomie voisine.`;
      case 'zh':
        return `欢迎来到「${siteName}」。您可以随时询问这里的历史故事、建筑特色、参观贴士或周边美食。`;
      case 'ja':
        return `「${siteName}」へようこそ。歴史・建築の見どころ・見学マナー・周辺グルメなど何でも聞いてください。`;
      default:
        return `Chào bạn tại ${siteName}. Bạn có thể hỏi bất cứ điều gì về lịch sử, kiến trúc, giờ mở cửa hoặc quán ngon xung quanh.`;
    }
  }
  switch (language) {
    case 'en':
      return 'Welcome to Vietnam. Ask me about Ho Chi Minh City landmarks, cultural etiquette, walking routes, or authentic local food nearby.';
    case 'fr':
      return 'Bienvenue au Vietnam. Interrogez-moi sur les monuments de Hô Chi Minh-Ville, les coutumes locales ou les meilleures adresses autour de vous.';
    case 'zh':
      return '欢迎来到越南。欢迎向我咨询胡志明市的历史遗迹、文化礼仪、步行路线或周边地道美食。';
    case 'ja':
      return 'ベトナムへようこそ。ホーチミンの歴史遺産、文化マナー、散策ルート、周辺のローカルグルメまでお気軽にご質問ください。';
    default:
      return 'Chào bạn! Hỏi mình về các di sản văn hóa, lịch sử, giờ mở cửa hoặc quán ăn ngon quanh vị trí của bạn nhé.';
  }
}

export const AiChatModal: React.FC<AiChatModalProps> = ({
  visible,
  selectedLanguage,
  onLanguageChange,
  contextSite,
  userLocation,
  onClose,
  onOpenSiteById,
}) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktop = Platform.OS === 'web' && width >= 680;
  const copy = AI_CHAT_COPY[selectedLanguage] || AI_CHAT_COPY.vi;

  const [scopedSite, setScopedSite] = useState<HeritageSite | null>(
    contextSite ?? null
  );
  const [inputText, setInputText] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [messages, setMessages] = useState<ChatBubbleItem[]>([]);
  const [suggestedQuestions, setSuggestedQuestions] = useState<string[]>([]);
  const [keyboardVisible, setKeyboardVisible] = useState<boolean>(false);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const handleClose = () => {
    Keyboard.dismiss();
    onClose();
  };

  const sheetDrag = useSheetDragGesture({
    enabled: !isDesktop && visible,
    allowDragDown: true,
    allowDragUp: false,
    dismissOnSwipeDown: true,
    onSwipeDown: handleClose,
    resetKey: visible,
  });

  useEffect(() => {
    if (!visible || Platform.OS === 'web') return;
    const showEvent =
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent =
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const subShow = Keyboard.addListener(showEvent, () => {
      setKeyboardVisible(true);
      setTimeout(() => {
        scrollRef.current?.scrollToEnd({ animated: true });
      }, 100);
    });
    const subHide = Keyboard.addListener(hideEvent, () => {
      setKeyboardVisible(false);
    });
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, [visible]);

  const scopedSiteName = scopedSite
    ? (scopedSite.translations[selectedLanguage] || scopedSite.translations.vi)
        .name
    : undefined;

  useEffect(() => {
    if (!visible) return;
    setScopedSite(contextSite ?? null);
  }, [visible, contextSite]);

  useEffect(() => {
    if (!visible) return;
    setMessages([
      {
        id: `welcome-${Date.now()}`,
        role: 'assistant',
        content: getGreetingMessage(selectedLanguage, scopedSiteName),
      },
    ]);
    setSuggestedQuestions(getDefaultQuestions(selectedLanguage, scopedSiteName));
  }, [visible, selectedLanguage, scopedSite?.id, scopedSiteName]);

  const handleSend = async (overrideQuestion?: string) => {
    const question = (overrideQuestion ?? inputText).trim();
    if (!question || isSending) return;

    const userMsg: ChatBubbleItem = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: question,
    };

    const history: ChatHistoryMessage[] = messages
      .filter((m) => !m.id.startsWith('welcome-'))
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg]);
    if (!overrideQuestion) setInputText('');
    setIsSending(true);

    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 60);

    const res = await sendAiChatMessage({
      question,
      language: selectedLanguage,
      site_id: scopedSite?.id ?? null,
      lat: userLocation[0],
      lng: userLocation[1],
      history,
    });

    setIsSending(false);

    if (res.ok) {
      const botMsg: ChatBubbleItem = {
        id: `bot-${Date.now()}`,
        role: 'assistant',
        content: res.data.answer,
        citations: res.data.citations,
        mode: res.data.mode,
      };
      setMessages((prev) => [...prev, botMsg]);
      if (res.data.suggested_questions?.length) {
        setSuggestedQuestions(res.data.suggested_questions.slice(0, 3));
      }
    } else {
      const fallbackMsg: ChatBubbleItem = {
        id: `offline-${Date.now()}`,
        role: 'assistant',
        content: res.isOffline
          ? getOfflineAiChatFallbackMessage(selectedLanguage)
          : res.error,
        mode: 'offline',
      };
      setMessages((prev) => [...prev, fallbackMsg]);
    }

    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 80);
  };

  if (!visible) return null;

  const canSend = inputText.trim().length > 0 && !isSending;

  const sheetView = (
    <View
      style={[
        styles.backdrop,
        isDesktop ? styles.backdropDesktop : styles.backdropMobile,
      ]}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleClose}
        accessibilityLabel={copy.closeA11y}
      />

      <KeyboardAvoidingView
        style={isDesktop ? styles.kbdDesktop : styles.kbdMobile}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View
          style={[
            styles.sheet,
            isDesktop
              ? styles.sheetDesktop
              : [styles.sheetMobile, sheetDrag.animatedSheetStyle],
          ]}
        >
          {!isDesktop && (
            <View
              {...sheetDrag.panHandlers}
              style={[styles.grabberWrap, sheetDrag.grabberWebStyle]}
              accessibilityRole="adjustable"
              accessibilityLabel={copy.closeA11y}
            >
              <View style={styles.grabber} />
            </View>
          )}

          {/* Clean Flat Header */}
          <View style={styles.header}>
            <View style={styles.headerTopRow}>
              <View style={styles.headerTitleWrap}>
                <Sparkles size={16} color={COLORS.accentDeep} strokeWidth={2} />
                <Text style={styles.headerTitle} numberOfLines={1}>
                  {copy.title}
                </Text>
              </View>

              <TouchableOpacity
                onPress={handleClose}
                style={styles.closeBtn}
                accessibilityLabel={copy.closeA11y}
                activeOpacity={0.75}
              >
                <X size={16} color={COLORS.inkSecondary} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>

            {/* 1-Tap 5-Language Strip + Optional Scoped Site Chip */}
            <View style={styles.metaBar}>
              <View style={styles.langStrip}>
                {SUPPORTED_LANGUAGES.map((lang) => {
                  const active = selectedLanguage === lang.code;
                  return (
                    <TouchableOpacity
                      key={lang.code}
                      onPress={() => onLanguageChange(lang.code)}
                      style={[styles.langPill, active && styles.langPillActive]}
                      activeOpacity={0.78}
                    >
                      <Text
                        style={[
                          styles.langPillText,
                          active && styles.langPillTextActive,
                        ]}
                      >
                        {lang.code.toUpperCase()}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {scopedSite && scopedSiteName && (
                <View style={styles.contextPill}>
                  <MapPin size={11} color={COLORS.accentDeep} strokeWidth={2.1} />
                  <Text style={styles.contextPillText} numberOfLines={1}>
                    {scopedSiteName}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setScopedSite(null)}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <X size={12} color={COLORS.inkMuted} />
                  </TouchableOpacity>
                </View>
              )}
            </View>
          </View>

          {/* Messages Feed */}
          <ScrollView
            ref={scrollRef}
            style={styles.messagesScroll}
            contentContainerStyle={styles.messagesContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <View
                  key={msg.id}
                  style={[
                    styles.bubbleWrap,
                    isUser ? styles.bubbleWrapUser : styles.bubbleWrapBot,
                  ]}
                >
                  <View
                    style={[
                      styles.bubble,
                      isUser ? styles.bubbleUser : styles.bubbleBot,
                    ]}
                  >
                    {!isUser && msg.mode === 'offline' && (
                      <View style={styles.offlineTag}>
                        <WifiOff size={11} color={COLORS.amber} strokeWidth={2} />
                        <Text style={styles.offlineTagText}>
                          {copy.offlineBadge}
                        </Text>
                      </View>
                    )}

                    <Text
                      style={[
                        styles.bubbleText,
                        isUser && styles.bubbleTextUser,
                      ]}
                    >
                      {msg.content}
                    </Text>

                    {!isUser && msg.citations && msg.citations.length > 0 && (
                      <View style={styles.citationsSection}>
                        <Text style={styles.citationsLabel}>
                          {copy.sourcesLabel}
                        </Text>
                        <View style={styles.citationsRow}>
                          {msg.citations.slice(0, 4).map((cit, idx) => (
                            <TouchableOpacity
                              key={`${cit.site_id}-${idx}`}
                              onPress={() => {
                                if (onOpenSiteById && cit.site_id) {
                                  handleClose();
                                  onOpenSiteById(cit.site_id);
                                }
                              }}
                              style={styles.citationChip}
                              activeOpacity={0.75}
                            >
                              <BookOpen
                                size={11}
                                color={COLORS.accentDeep}
                                strokeWidth={2}
                              />
                              <Text
                                style={styles.citationChipText}
                                numberOfLines={1}
                              >
                                {cit.site_name}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}
                  </View>
                </View>
              );
            })}

            {isSending && (
              <View style={[styles.bubbleWrap, styles.bubbleWrapBot]}>
                <View
                  style={[styles.bubble, styles.bubbleBot, styles.typingBox]}
                >
                  <ActivityIndicator size="small" color={COLORS.accent} />
                  <Text style={styles.typingText}>{copy.typing}</Text>
                </View>
              </View>
            )}
          </ScrollView>

          {/* Horizontal Quick Prompt Suggestions */}
          {suggestedQuestions.length > 0 && !isSending && !keyboardVisible && (
            <View style={styles.suggestionsWrap}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.suggestionsRow}
              >
                {suggestedQuestions.slice(0, 3).map((q, idx) => (
                  <TouchableOpacity
                    key={idx}
                    onPress={() => void handleSend(q)}
                    style={styles.suggestionChip}
                    activeOpacity={0.78}
                  >
                    <Text style={styles.suggestionText} numberOfLines={2}>
                      {q}
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {/* Apple-Style Minimal Composer */}
          <View
            style={[
              styles.composerWrap,
              {
                paddingBottom: isDesktop
                  ? 14
                  : keyboardVisible
                    ? 10
                    : Math.max(insets.bottom, 12),
              },
            ]}
          >
            <View style={styles.composerBar}>
              <TextInput
                value={inputText}
                onChangeText={setInputText}
                onFocus={() => {
                  setTimeout(() => {
                    scrollRef.current?.scrollToEnd({ animated: true });
                  }, 120);
                }}
                placeholder={copy.placeholder}
                placeholderTextColor={COLORS.inkMuted}
                style={styles.composerInput}
                multiline
                maxLength={600}
                returnKeyType="send"
                blurOnSubmit={false}
                onSubmitEditing={() => void handleSend()}
              />
              <TouchableOpacity
                onPress={() => void handleSend()}
                disabled={!canSend}
                style={[styles.sendBtn, !canSend && styles.sendBtnDisabled]}
                activeOpacity={0.85}
                accessibilityLabel={copy.sendA11y}
              >
                <ArrowUp
                  size={17}
                  color={canSend ? COLORS.onAccent : COLORS.inkMuted}
                  strokeWidth={2.5}
                />
              </TouchableOpacity>
            </View>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );

  if (Platform.OS === 'web') {
    return <View style={styles.webFixedPortal}>{sheetView}</View>;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      presentationStyle="overFullScreen"
      onRequestClose={handleClose}
    >
      {sheetView}
    </Modal>
  );
};

const styles = StyleSheet.create({
  webFixedPortal: {
    position: 'fixed' as unknown as 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 20, 0.36)',
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
        } as object)
      : {}),
  },
  backdropDesktop: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  backdropMobile: {
    justifyContent: 'flex-end',
  },
  kbdDesktop: {
    width: '100%',
    maxWidth: 468,
    height: '82%',
    maxHeight: 680,
  },
  kbdMobile: {
    width: '100%',
    height: '86%',
  },
  sheet: {
    flex: 1,
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
    ...SHADOWS.floating,
  },
  sheetDesktop: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sheetMobile: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  grabberWrap: {
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.borderStrong,
  },
  header: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    gap: 10,
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flex: 1,
  },
  headerTitle: {
    fontSize: 17.5,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: COLORS.ink,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metaBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  langStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: 10,
    padding: 2.5,
    gap: 2,
  },
  langPill: {
    paddingHorizontal: 8.5,
    paddingVertical: 4,
    borderRadius: 7.5,
  },
  langPillActive: {
    backgroundColor: COLORS.surface,
    ...SHADOWS.card,
  },
  langPillText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  langPillTextActive: {
    color: COLORS.ink,
    fontWeight: '700',
  },
  contextPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: 210,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
  },
  contextPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.accentDeep,
    flexShrink: 1,
  },
  messagesScroll: {
    flex: 1,
  },
  messagesContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
  },
  bubbleWrap: {
    width: '100%',
    flexDirection: 'row',
  },
  bubbleWrapUser: {
    justifyContent: 'flex-end',
  },
  bubbleWrapBot: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '86%',
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10.5,
    gap: 6,
  },
  bubbleUser: {
    backgroundColor: COLORS.accent,
    borderBottomRightRadius: 5,
  },
  bubbleBot: {
    backgroundColor: COLORS.bg,
    borderBottomLeftRadius: 5,
  },
  offlineTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  offlineTagText: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.amber,
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20.5,
    color: COLORS.ink,
  },
  bubbleTextUser: {
    color: COLORS.onAccent,
  },
  citationsSection: {
    marginTop: 4,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    gap: 6,
  },
  citationsLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.inkMuted,
  },
  citationsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  citationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    maxWidth: '100%',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
  },
  citationChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: COLORS.accentDeep,
    flexShrink: 1,
  },
  typingBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
  },
  typingText: {
    fontSize: 13,
    color: COLORS.inkMuted,
  },
  suggestionsWrap: {
    paddingTop: 6,
    paddingBottom: 6,
  },
  suggestionsRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  suggestionChip: {
    maxWidth: 230,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    backgroundColor: COLORS.bg,
  },
  suggestionText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: COLORS.inkSecondary,
  },
  composerWrap: {
    paddingHorizontal: 14,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  composerBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    backgroundColor: COLORS.bg,
    borderRadius: 22,
    paddingLeft: 14,
    paddingRight: 5,
    paddingVertical: 5,
  },
  composerInput: {
    flex: 1,
    maxHeight: 96,
    paddingVertical: 7,
    fontSize: 14,
    lineHeight: 19,
    color: COLORS.ink,
  },
  sendBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    backgroundColor: COLORS.surfaceMuted,
  },
});
