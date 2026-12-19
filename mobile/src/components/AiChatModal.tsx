import { Text, TextInput } from './Typography';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
  ChevronRight,
  Clock,
  Compass,
  Landmark,
  MapPin,
  Sparkles,
  Utensils,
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
import { answerLocal } from '../services/localHeritageChat';
import { gemma } from '../services/gemma';
import { OfflineGuideBar } from './OfflineGuideBar';
import { useSheetDragGesture } from '../hooks/useSheetDragGesture';
import { COLORS, RADII, SHADOWS } from '../theme';

export interface AiChatModalProps {
  visible: boolean;
  sites: HeritageSite[];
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
  mode?: 'ollama' | 'gemini' | 'fallback' | 'offline' | 'gemma' | 'catalog';
}

interface QuickPromptItem {
  icon: 'landmark' | 'clock' | 'food' | 'compass';
  label: string;
  query: string;
}

interface AiChatCopy {
  title: string;
  globalSub: string;
  emptyGlobalHeadline: string;
  emptyGlobalBody: string;
  emptySiteBody: string;
  closeA11y: string;
  switchLangA11y: string;
  clearSiteA11y: string;
  sendA11y: string;
  typing: string;
  offlineBadge: string;
  sourcesLabel: string;
  placeholder: string;
}

const AI_CHAT_COPY: Record<SupportedLanguage, AiChatCopy> = {
  vi: {
    title: 'Hướng dẫn DiGo',
    globalSub: 'Đồng hành khám phá di sản Việt',
    emptyGlobalHeadline: 'Bạn muốn khám phá gì hôm nay?',
    emptyGlobalBody: 'Hỏi về lịch sử, kiến trúc, lộ trình đi bộ hoặc quán ngon quanh đây.',
    emptySiteBody: 'Hỏi nhanh về lịch sử, giờ mở cửa, giá vé hoặc món ngon gần đây.',
    closeA11y: 'Đóng Hướng dẫn DiGo',
    switchLangA11y: 'Đổi ngôn ngữ',
    clearSiteA11y: 'Hỏi toàn TP.HCM',
    sendA11y: 'Gửi câu hỏi',
    typing: 'Đang trả lời…',
    offlineBadge: 'Ngoại tuyến',
    sourcesLabel: 'Địa điểm liên quan',
    placeholder: 'Hỏi về lịch sử, giá vé, quán ngon…',
  },
  en: {
    title: 'DiGo Guide',
    globalSub: 'Vietnam heritage companion',
    emptyGlobalHeadline: 'Explore Vietnam with DiGo',
    emptyGlobalBody: 'History, cultural etiquette, walking routes & local food nearby.',
    emptySiteBody: 'Ask about its story, opening hours, tickets, or nearby local food.',
    closeA11y: 'Close DiGo Guide',
    switchLangA11y: 'Switch language',
    clearSiteA11y: 'Ask about all of Ho Chi Minh City',
    sendA11y: 'Send message',
    typing: 'Thinking…',
    offlineBadge: 'Offline',
    sourcesLabel: 'Related places',
    placeholder: 'Ask about history, tickets, local food…',
  },
  fr: {
    title: 'Guide DiGo',
    globalSub: 'Votre guide du patrimoine vietnamien',
    emptyGlobalHeadline: 'Explorez le Vietnam avec DiGo',
    emptyGlobalBody: 'Histoire, coutumes locales, balades à pied et gastronomie.',
    emptySiteBody: 'Histoire, horaires, tarifs ou bonnes adresses juste à côté.',
    closeA11y: 'Fermer Guide DiGo',
    switchLangA11y: 'Changer de langue',
    clearSiteA11y: 'Poser une question générale',
    sendA11y: 'Envoyer',
    typing: 'Recherche…',
    offlineBadge: 'Hors ligne',
    sourcesLabel: 'Lieux associés',
    placeholder: 'Histoire, horaires, gastronomie locale…',
  },
  zh: {
    title: 'DiGo 导游',
    globalSub: '越南文化遗产随行向导',
    emptyGlobalHeadline: '和 DiGo 一起探索越南',
    emptyGlobalBody: '历史故事、参观礼仪、步行路线与周边地道美食。',
    emptySiteBody: '可询问这里的历史建筑、开放时间、门票或附近美食。',
    closeA11y: '关闭 DiGo 导游',
    switchLangA11y: '切换语言',
    clearSiteA11y: '切换为全市咨询',
    sendA11y: '发送',
    typing: '正在回答…',
    offlineBadge: '离线',
    sourcesLabel: '相关景点',
    placeholder: '询问历史、门票、开放时间或周边美食…',
  },
  ja: {
    title: 'DiGo ガイド',
    globalSub: 'ベトナム文化遺産ガイド',
    emptyGlobalHeadline: 'DiGo とベトナムを巡ろう',
    emptyGlobalBody: '歴史や文化マナー、徒歩ルート、周辺グルメまでご案内します。',
    emptySiteBody: '見どころ・開館時間・入場料・近くのグルメを気軽に質問できます。',
    closeA11y: 'DiGo ガイドを閉じる',
    switchLangA11y: '言語を切替',
    clearSiteA11y: 'ホーチミン全体の質問に切替',
    sendA11y: '送信',
    typing: '回答を作成中…',
    offlineBadge: 'オフライン',
    sourcesLabel: '関連スポット',
    placeholder: '歴史・営業時間・周辺グルメを質問…',
  },
};

function getQuickPrompts(
  language: SupportedLanguage,
  siteName?: string
): QuickPromptItem[] {
  if (siteName) {
    switch (language) {
      case 'en':
        return [
          {
            icon: 'landmark',
            label: 'History & architectural highlights',
            query: `What is the history and architectural highlights of ${siteName}?`,
          },
          {
            icon: 'clock',
            label: 'Opening hours, tickets & visitor tips',
            query: `Opening hours, ticket price, and dress code tips for ${siteName}?`,
          },
          {
            icon: 'food',
            label: 'Best Vietnamese food nearby',
            query: `Recommend the best local Vietnamese food near ${siteName}.`,
          },
        ];
      case 'fr':
        return [
          {
            icon: 'landmark',
            label: 'Histoire et architecture',
            query: `Quelle est l’histoire et l’architecture de ${siteName} ?`,
          },
          {
            icon: 'clock',
            label: 'Horaires, tarif et conseils pratiques',
            query: `Horaires d’ouverture, tarif et tenue conseillée pour ${siteName} ?`,
          },
          {
            icon: 'food',
            label: 'Meilleurs restaurants à proximité',
            query: `Où goûter la cuisine vietnamienne près de ${siteName} ?`,
          },
        ];
      case 'zh':
        return [
          {
            icon: 'landmark',
            label: '历史故事与建筑亮点',
            query: `${siteName}的历史背景和建筑亮点是什么？`,
          },
          {
            icon: 'clock',
            label: '开放时间、门票与参观礼仪',
            query: `${siteName}的开放时间、门票价格和参观注意事项？`,
          },
          {
            icon: 'food',
            label: '附近必吃越南美食',
            query: `${siteName}附近有哪些值得推荐的地道越南餐厅？`,
          },
        ];
      case 'ja':
        return [
          {
            icon: 'landmark',
            label: '歴史と建築の見どころ',
            query: `${siteName}の歴史と建築の見どころを教えてください。`,
          },
          {
            icon: 'clock',
            label: '開館時間・入場料・服装マナー',
            query: `${siteName}の開館時間、入場料、見学マナーは？`,
          },
          {
            icon: 'food',
            label: '周辺のおすすめベトナム料理',
            query: `${siteName}周辺のおすすめローカルグルメを教えて。`,
          },
        ];
      default:
        return [
          {
            icon: 'landmark',
            label: 'Lịch sử & điểm nhấn kiến trúc',
            query: `Lịch sử và kiến trúc của ${siteName} có điểm gì nổi bật?`,
          },
          {
            icon: 'clock',
            label: 'Giờ mở cửa, giá vé & lưu ý tham quan',
            query: `Giờ mở cửa, giá vé và lưu ý khi tham quan ${siteName}?`,
          },
          {
            icon: 'food',
            label: 'Quán ngon nổi tiếng gần đây',
            query: `Quanh ${siteName} có những quán ăn nào ngon nhất?`,
          },
        ];
    }
  }

  switch (language) {
    case 'en':
      return [
        {
          icon: 'compass',
          label: 'Best 2-hour walking route in District 1',
          query: 'Suggest the best 2-hour heritage walking route in District 1.',
        },
        {
          icon: 'landmark',
          label: 'Must-visit museums & cultural landmarks',
          query: 'Which museums and landmarks in Ho Chi Minh City are must-visit?',
        },
        {
          icon: 'food',
          label: 'Authentic Pho & Banh Mi nearby',
          query: 'Where can I try authentic Pho and Banh Mi near District 1?',
        },
      ];
    case 'fr':
      return [
        {
          icon: 'compass',
          label: 'Meilleure balade de 2 h dans le 1er arr.',
          query: 'Quel est le meilleur parcours patrimoine à pied de 2 h dans le 1er arrondissement ?',
        },
        {
          icon: 'landmark',
          label: 'Musées et monuments incontournables',
          query: 'Quels musées et monuments sont incontournables à Hô Chi Minh-Ville ?',
        },
        {
          icon: 'food',
          label: 'Où manger un vrai Phở ou Bánh mì',
          query: 'Où déguster un bon Phở ou Bánh mì près du centre ?',
        },
      ];
    case 'zh':
      return [
        {
          icon: 'compass',
          label: '第一郡最推荐的 2 小时步行路线',
          query: '推荐一条第一郡最经典的 2 小时历史步行游览路线。',
        },
        {
          icon: 'landmark',
          label: '胡志明市必去博物馆与地标',
          query: '胡志明市有哪些必去的博物馆和历史地标？',
        },
        {
          icon: 'food',
          label: '附近正宗河粉与越南法棍',
          query: '第一郡附近哪里能吃到正宗的越南河粉和法棍？',
        },
      ];
    case 'ja':
      return [
        {
          icon: 'compass',
          label: '1区のおすすめ2時間徒歩ルート',
          query: 'ホーチミン1区でおすすめの2時間歴史散策ルートを教えて。',
        },
        {
          icon: 'landmark',
          label: '必見の博物館・歴史名所',
          query: 'ホーチミン市で必見の博物館と文化遺産はどこですか？',
        },
        {
          icon: 'food',
          label: '近くで本格的なフォーとバインミー',
          query: '1区周辺で本格的なフォーやバインミーが美味しいお店は？',
        },
      ];
    default:
      return [
        {
          icon: 'compass',
          label: 'Lộ trình đi bộ 2 giờ đẹp nhất Quận 1',
          query: 'Gợi ý lộ trình đi bộ tham quan di sản 2 giờ quanh Quận 1?',
        },
        {
          icon: 'landmark',
          label: 'Những bảo tàng & di tích nổi bật nhất',
          query: 'Những bảo tàng và di tích nổi bật nhất tại TP.HCM?',
        },
        {
          icon: 'food',
          label: 'Quán ngon gần Dinh Độc Lập & Bến Thành',
          query: 'Gợi ý quán ăn ngon gần Dinh Độc Lập và Chợ Bến Thành?',
        },
      ];
  }
}

function renderPromptIcon(icon: QuickPromptItem['icon']) {
  switch (icon) {
    case 'clock':
      return <Clock size={15} color={COLORS.accentDeep} strokeWidth={2} />;
    case 'food':
      return <Utensils size={15} color={COLORS.accentDeep} strokeWidth={2} />;
    case 'compass':
      return <Compass size={15} color={COLORS.accentDeep} strokeWidth={2} />;
    default:
      return <Landmark size={15} color={COLORS.accentDeep} strokeWidth={2} />;
  }
}

export const AiChatModal: React.FC<AiChatModalProps> = ({
  visible,
  sites,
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
  const [localEnabled, setLocalEnabled] = useState(false);
  const [installed, setInstalled] = useState(false);
  const canUseLocal = Platform.OS === 'android' && selectedLanguage === 'vi';
  const localOnly = canUseLocal && localEnabled;
  const session = useRef(0);
  useEffect(() => {
    if (!visible || !gemma) return;
    let current = true;
    gemma.isInstalled().then(value => {
      if (current) setInstalled(value);
    }).catch(() => { if (current) setInstalled(false); });
    return () => { current = false; };
  }, [visible]);

  const [inputText, setInputText] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [messages, setMessages] = useState<ChatBubbleItem[]>([]);
  const [followUpQuestions, setFollowUpQuestions] = useState<string[]>([]);
  const [keyboardVisible, setKeyboardVisible] = useState<boolean>(false);

  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const handleClose = () => {
    Keyboard.dismiss();
    onClose();
  };

  const handleCycleLanguage = () => {
    const idx = SUPPORTED_LANGUAGES.findIndex(
      (l) => l.code === selectedLanguage
    );
    const next = SUPPORTED_LANGUAGES[(idx + 1) % SUPPORTED_LANGUAGES.length];
    onLanguageChange(next.code);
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
    session.current++;
    setInputText('');
    setIsSending(false);
    setMessages([]);
    setFollowUpQuestions([]);
  }, [visible, scopedSite?.id, localOnly]);

  const quickPrompts: QuickPromptItem[] = localOnly && !scopedSiteName
    ? [
        { icon: 'landmark', label: 'Lịch sử Dinh Độc Lập', query: 'Dinh Độc Lập có lịch sử như thế nào?' },
        { icon: 'clock', label: 'Giờ mở cửa Bảo tàng Chứng tích Chiến tranh', query: 'Bảo tàng Chứng tích Chiến tranh mở cửa mấy giờ?' },
        { icon: 'food', label: 'Quán ăn gần Chợ Bến Thành', query: 'Quanh Chợ Bến Thành có quán ăn nào?' },
      ]
    : getQuickPrompts(selectedLanguage, scopedSiteName);

  const handleSend = async (overrideQuestion?: string) => {
    const question = (overrideQuestion ?? inputText).trim();
    if (!question || isSending) return;

    const turn = session.current;
    const userMsg: ChatBubbleItem = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: question,
    };

    const history: ChatHistoryMessage[] = messages
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg]);
    if (!overrideQuestion) setInputText('');
    setIsSending(true);

    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 60);

    try {
      const res = localOnly ? null : await sendAiChatMessage({
        question,
        language: selectedLanguage,
        site_id: scopedSite?.id ?? null,
        lat: userLocation[0],
        lng: userLocation[1],
        history,
      });
      if (turn !== session.current) return;

      let reply: ChatBubbleItem;
      const id = 'bot-' + Date.now();
      if (res?.ok) {
        reply = { id, role: 'assistant', content: res.data.answer,
          citations: res.data.citations, mode: res.data.mode };
        setFollowUpQuestions(res.data.suggested_questions?.slice(0, 3) ?? []);
      } else if (localOnly || (canUseLocal && res?.isOffline)) {
        const previous = [...messages].reverse().find(m => m.citations?.length === 1);
        const result = await answerLocal(
          question, sites, previous?.citations?.[0].site_id ?? scopedSite?.id,
          installed ? gemma?.generate.bind(gemma) : undefined
        );
        if (turn !== session.current) return;
        reply = { id, role: 'assistant', mode: result.mode, citations: result.citations,
          content: result.generationFailed
            ? 'Gemma chưa chạy được. Đây là tư liệu trong danh mục.\n\n' + result.answer
            : result.answer };
        setFollowUpQuestions([]);
      } else {
        reply = { id, role: 'assistant', mode: 'offline',
          content: !res || res.isOffline ? getOfflineAiChatFallbackMessage(selectedLanguage) : res.error };
      }
      setMessages(prev => [...prev, reply]);
    } catch {
      if (turn !== session.current) return;
      setMessages(prev => [...prev, {
        id: 'error-' + Date.now(), role: 'assistant', mode: 'offline',
        content: localOnly ? 'Không thể đọc danh mục trên máy. Hãy thử lại.' :
          getOfflineAiChatFallbackMessage(selectedLanguage),
      }]);
    } finally {
      if (turn === session.current) setIsSending(false);
    }

    setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 80);
  };

  if (!visible) return null;

  const canSend = inputText.trim().length > 0 && !isSending;
  const isEmptyState = messages.length === 0 && !isSending;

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

          {/* Single-Row Minimalist Apple Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {scopedSiteName && selectedLanguage === 'vi' ? 'Hỏi về di tích' : copy.title}
              </Text>
              {scopedSite && scopedSiteName ? (
                <TouchableOpacity
                  onPress={() => setScopedSite(null)}
                  activeOpacity={0.7}
                  style={styles.headerSubRow}
                  accessibilityLabel={copy.clearSiteA11y}
                >
                  <MapPin size={11} color={COLORS.accentDeep} strokeWidth={2.2} />
                  <Text style={styles.headerSubSite} numberOfLines={1}>
                    {scopedSiteName}
                  </Text>
                  <X size={11} color={COLORS.inkMuted} strokeWidth={2.2} />
                </TouchableOpacity>
              ) : (
                <Text style={styles.headerSubMuted} numberOfLines={1}>
                  {copy.globalSub}
                </Text>
              )}
            </View>

            <View style={styles.headerRight}>
              <TouchableOpacity
                onPress={localOnly ? () => {
                  Alert.alert('Tra cứu tiếng Việt', 'Tắt tra cứu ngoại tuyến để chuyển ngôn ngữ và sử dụng máy chủ.');
                } : handleCycleLanguage}
                style={styles.langCycleBtn}
                accessibilityLabel={copy.switchLangA11y}
                activeOpacity={0.75}
              >
                <Text style={styles.langCycleText}>
                  {selectedLanguage.toUpperCase()}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={handleClose}
                style={styles.closeBtn}
                accessibilityRole="button"
                accessibilityLabel={copy.closeA11y}
                activeOpacity={0.75}
              >
                <X size={16} color={COLORS.inkSecondary} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>
          </View>

          {canUseLocal && (
            <OfflineGuideBar enabled={localOnly} installed={installed} busy={isSending}
              onEnable={setLocalEnabled} onInstall={setInstalled} />
          )}

          {/* Body: Centered Apple/ChatGPT Empty State OR Active Conversation */}
          {isEmptyState ? (
            <ScrollView
              style={styles.messagesScroll}
              contentContainerStyle={styles.emptyContainer}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={styles.emptyHero}>
                <View style={styles.emptyBadge}>
                  <Sparkles size={22} color={COLORS.accentDeep} strokeWidth={1.9} />
                </View>
                <Text style={styles.emptyHeadline} numberOfLines={2}>
                  {scopedSiteName || copy.emptyGlobalHeadline}
                </Text>
                <Text style={styles.emptyBody}>
                  {localOnly && !scopedSiteName
                    ? 'Nhập tên địa điểm để hỏi về lịch sử, kiến trúc, giờ mở cửa hoặc quán ăn.'
                    : scopedSiteName ? copy.emptySiteBody : copy.emptyGlobalBody}
                </Text>
              </View>

              <View style={styles.promptStack}>
                {quickPrompts.map((item, idx) => (
                  <TouchableOpacity
                    key={idx}
                    onPress={() => void handleSend(item.query)}
                    style={styles.promptRow}
                    activeOpacity={0.75}
                  >
                    <View style={styles.promptIconCircle}>
                      {renderPromptIcon(item.icon)}
                    </View>
                    <Text style={styles.promptLabel} numberOfLines={1}>
                      {item.label}
                    </Text>
                    <ChevronRight
                      size={15}
                      color={COLORS.inkMuted}
                      strokeWidth={2}
                    />
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          ) : (
            <>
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
                        {!isUser && selectedLanguage === 'vi' && (msg.mode === 'ollama' || msg.mode === 'fallback') && (
                          <Text style={styles.sourceTag}>
                            {msg.citations?.length
                              ? (msg.mode === 'ollama' ? 'Ollama · Tư liệu DiGo' : 'Tra cứu danh mục DiGo')
                              : (msg.mode === 'ollama' ? 'Ollama · Trò chuyện' : 'DiGo')}
                          </Text>
                        )}
                        {!isUser && (msg.mode === 'offline' || msg.mode === 'gemma' || msg.mode === 'catalog') && (
                          <View style={styles.offlineTag}>
                            <WifiOff
                              size={11}
                              color={COLORS.amber}
                              strokeWidth={2}
                            />
                            <Text style={styles.offlineTagText}>
                              {msg.mode === 'gemma' ? 'Gemma 3 · Trên máy'
                                : msg.mode === 'catalog' ? 'Danh mục trên máy' : copy.offlineBadge}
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

                        {!isUser &&
                          msg.citations &&
                          msg.citations.length > 0 && (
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
                      style={[
                        styles.bubble,
                        styles.bubbleBot,
                        styles.typingBox,
                      ]}
                    >
                      <ActivityIndicator size="small" color={COLORS.accent} />
                      <Text style={styles.typingText}>{copy.typing}</Text>
                    </View>
                  </View>
                )}
              </ScrollView>

              {followUpQuestions.length > 0 &&
                !isSending &&
                !keyboardVisible && (
                  <View style={styles.followUpWrap}>
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.followUpRow}
                    >
                      {followUpQuestions.map((q, idx) => (
                        <TouchableOpacity
                          key={idx}
                          onPress={() => void handleSend(q)}
                          style={styles.followUpChip}
                          activeOpacity={0.78}
                        >
                          <Text style={styles.followUpText} numberOfLines={1}>
                            {q}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  </View>
                )}
            </>
          )}

          {/* Minimalist Pill Composer */}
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
    maxWidth: 456,
    height: '80%',
    maxHeight: 640,
  },
  kbdMobile: {
    width: '100%',
    height: '84%',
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
    paddingBottom: 4,
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: COLORS.borderStrong,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 8,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: COLORS.ink,
  },
  headerSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  headerSubSite: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.accentDeep,
    flexShrink: 1,
  },
  headerSubMuted: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  langCycleBtn: {
    minWidth: 34,
    height: 32,
    paddingHorizontal: 9,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  langCycleText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: COLORS.ink,
    letterSpacing: 0.2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  messagesScroll: {
    flex: 1,
  },
  // --- Centered ChatGPT / Apple Empty State ---
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: 20,
    paddingVertical: 20,
    gap: 24,
  },
  emptyHero: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
  },
  emptyBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyHeadline: {
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.3,
    color: COLORS.ink,
    textAlign: 'center',
  },
  emptyBody: {
    fontSize: 13.5,
    lineHeight: 19,
    color: COLORS.inkMuted,
    textAlign: 'center',
    maxWidth: 300,
  },
  promptStack: {
    gap: 8,
  },
  promptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 12,
  },
  promptIconCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  promptLabel: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.ink,
  },
  // --- Active Chat Thread ---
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
  sourceTag: {
    fontSize: 11,
    fontWeight: '600',
    color: COLORS.accentDeep,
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
  followUpWrap: {
    paddingTop: 4,
    paddingBottom: 6,
  },
  followUpRow: {
    paddingHorizontal: 16,
    gap: 8,
  },
  followUpChip: {
    maxWidth: 240,
    paddingHorizontal: 12,
    paddingVertical: 7.5,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
  },
  followUpText: {
    fontSize: 12.5,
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
