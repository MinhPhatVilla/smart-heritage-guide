import { Text, TextInput } from './Typography';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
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
import { CameraView, type CameraType, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import {
  Camera,
  Check,
  ChevronLeft,
  Headphones,
  ImagePlus,
  MapPin,
  RefreshCw,
  ScanEye,
  Star,
  X,
} from 'lucide-react-native';
import {
  CapturedPhoto,
  HeritageSite,
  SupportedLanguage,
} from '../types/heritage';
import {
  VisionIdentifyResponse,
  identifyHeritageFromImage,
} from '../services/aiService';
import { useSheetDragGesture } from '../hooks/useSheetDragGesture';
import { COLORS, RADII, SHADOWS } from '../theme';

export interface PhotoCaptureModalProps {
  visible?: boolean;
  site: HeritageSite;
  walkingDurationSeconds: number;
  walkingDistanceMeters: number;
  userLocation?: [number, number];
  selectedLanguage?: SupportedLanguage;
  onClose: () => void;
  onOpenRecognizedSite?: (siteId: string) => void;
  onSaveCheckIn: (data: {
    photo: CapturedPhoto;
    userNote: string;
    userRating: number;
    walkingDurationSeconds: number;
    walkingDistanceMeters: number;
    imageBase64?: string | null;
    mimeType?: string;
    visionDetectedSiteId?: string | null;
    visionConfidence?: number | null;
  }) => void | Promise<void>;
}

interface CheckInCopy {
  skipPhoto: string;
  retakeBtn: string;
  reviewTitle: string;
  closeA11y: string;
  galleryA11y: string;
  shutterA11y: string;
  flipA11y: string;
  cameraPermissionTitle: string;
  cameraPermissionSub: string;
  enableCameraBtn: string;
  pickFromGalleryBtn: string;
  webNoCameraTitle: string;
  webNoCameraSub: string;
  cameraHint: string;
  ratingHeading: string;
  noteHeading: string;
  optionalTag: string;
  notePlaceholder: string;
  addPhotoLabel: string;
  cameraShort: string;
  galleryShort: string;
  aiScanBtn: string;
  aiScanning: string;
  aiUnmatched: string;
  aiOpenAudio: string;
  saveCta: string;
  savingCta: string;
  galleryPermissionErr: string;
  galleryOpenErr: string;
  cameraCaptureErr: string;
  visionReadErr: string;
  ratingLabels: Record<number, string>;
}

const CHECKIN_COPY: Record<SupportedLanguage, CheckInCopy> = {
  vi: {
    skipPhoto: 'Bỏ qua',
    retakeBtn: 'Chụp lại',
    reviewTitle: 'Check-in',
    closeA11y: 'Đóng check-in',
    galleryA11y: 'Chọn ảnh từ thư viện',
    shutterA11y: 'Chụp ảnh check-in',
    flipA11y: 'Đổi camera trước sau',
    cameraPermissionTitle: 'Cần quyền truy cập máy ảnh',
    cameraPermissionSub:
      'Cho phép DiGo mở máy ảnh để chụp kỷ niệm tại di sản, hoặc chọn ảnh từ thư viện.',
    enableCameraBtn: 'Bật máy ảnh',
    pickFromGalleryBtn: 'Chọn từ thư viện',
    webNoCameraTitle: 'Không kết nối được máy ảnh',
    webNoCameraSub:
      'Bạn có thể chọn ảnh có sẵn từ thư viện ở góc dưới trái hoặc bấm Bỏ qua.',
    cameraHint: 'Chạm nút tròn để chụp · Ảnh thư viện ở góc trái',
    ratingHeading: 'Trải nghiệm của bạn',
    noteHeading: 'Nhận xét',
    optionalTag: 'Không bắt buộc',
    notePlaceholder: 'Chia sẻ cảm nhận của bạn về di sản này…',
    addPhotoLabel: 'Thêm ảnh kỷ niệm',
    cameraShort: 'Máy ảnh',
    galleryShort: 'Thư viện',
    aiScanBtn: 'Nhận diện di sản',
    aiScanning: 'Đang nhận diện…',
    aiUnmatched: 'Chưa xác định được di sản khớp trong ảnh',
    aiOpenAudio: 'Mở thuyết minh ngay',
    saveCta: 'Hoàn tất Check-in',
    savingCta: 'Đang lưu…',
    galleryPermissionErr:
      'Chưa được cấp quyền Thư viện ảnh. Vui lòng bật trong Cài đặt.',
    galleryOpenErr: 'Không thể mở thư viện ảnh. Vui lòng thử lại.',
    cameraCaptureErr:
      'Chưa chụp được ảnh. Vui lòng thử lại hoặc chọn ảnh từ thư viện.',
    visionReadErr: 'Không đọc được dữ liệu ảnh để nhận diện.',
    ratingLabels: {
      1: 'Chưa hài lòng',
      2: 'Tạm ổn',
      3: 'Bình thường',
      4: 'Hài lòng',
      5: 'Tuyệt vời',
    },
  },
  en: {
    skipPhoto: 'Skip',
    retakeBtn: 'Retake',
    reviewTitle: 'Check in',
    closeA11y: 'Close check-in',
    galleryA11y: 'Choose from photo library',
    shutterA11y: 'Take check-in photo',
    flipA11y: 'Switch camera',
    cameraPermissionTitle: 'Camera access needed',
    cameraPermissionSub:
      'Allow DiGo to open the camera to capture a memory, or pick a photo from your library.',
    enableCameraBtn: 'Enable camera',
    pickFromGalleryBtn: 'Choose from library',
    webNoCameraTitle: 'Camera unavailable',
    webNoCameraSub:
      'Pick a photo from your library at bottom left, or tap Skip to continue.',
    cameraHint: 'Tap shutter to capture · Library at bottom left',
    ratingHeading: 'Your experience',
    noteHeading: 'Review',
    optionalTag: 'Optional',
    notePlaceholder: 'Share a note about this heritage site…',
    addPhotoLabel: 'Add a photo',
    cameraShort: 'Camera',
    galleryShort: 'Library',
    aiScanBtn: 'Identify place',
    aiScanning: 'Identifying…',
    aiUnmatched: 'No matching heritage site found in this photo',
    aiOpenAudio: 'Open audio guide',
    saveCta: 'Complete Check-in',
    savingCta: 'Saving…',
    galleryPermissionErr:
      'Photo library permission denied. Please enable it in Settings.',
    galleryOpenErr: 'Could not open photo library. Please try again.',
    cameraCaptureErr:
      'Could not take photo. Try again or pick from your library.',
    visionReadErr: 'Could not read image data for recognition.',
    ratingLabels: {
      1: 'Poor',
      2: 'Fair',
      3: 'Okay',
      4: 'Great',
      5: 'Amazing',
    },
  },
  fr: {
    skipPhoto: 'Passer',
    retakeBtn: 'Reprendre',
    reviewTitle: 'Check-in',
    closeA11y: 'Fermer le check-in',
    galleryA11y: 'Choisir depuis la galerie',
    shutterA11y: 'Prendre une photo',
    flipA11y: 'Changer de caméra',
    cameraPermissionTitle: 'Accès caméra requis',
    cameraPermissionSub:
      'Autorisez DiGo à ouvrir la caméra ou choisissez une photo dans votre galerie.',
    enableCameraBtn: 'Activer la caméra',
    pickFromGalleryBtn: 'Galerie photo',
    webNoCameraTitle: 'Caméra indisponible',
    webNoCameraSub:
      'Choisissez une photo en bas à gauche ou appuyez sur Passer.',
    cameraHint: 'Appuyez pour capturer · Galerie en bas à gauche',
    ratingHeading: 'Votre expérience',
    noteHeading: 'Avis',
    optionalTag: 'Facultatif',
    notePlaceholder: 'Partagez votre impression sur ce lieu…',
    addPhotoLabel: 'Ajouter une photo',
    cameraShort: 'Caméra',
    galleryShort: 'Galerie',
    aiScanBtn: 'Identifier',
    aiScanning: 'Analyse…',
    aiUnmatched: 'Aucun site reconnu sur cette photo',
    aiOpenAudio: 'Ouvrir l’audioguide',
    saveCta: 'Valider le Check-in',
    savingCta: 'Enregistrement…',
    galleryPermissionErr: 'Accès à la galerie refusé.',
    galleryOpenErr: 'Impossible d’ouvrir la galerie.',
    cameraCaptureErr: 'Impossible de prendre la photo.',
    visionReadErr: 'Impossible de lire l’image.',
    ratingLabels: {
      1: 'Décevant',
      2: 'Moyen',
      3: 'Bien',
      4: 'Très bien',
      5: 'Excellent',
    },
  },
  zh: {
    skipPhoto: '跳过',
    retakeBtn: '重拍',
    reviewTitle: '打卡',
    closeA11y: '关闭打卡',
    galleryA11y: '从相册选择',
    shutterA11y: '拍摄打卡照片',
    flipA11y: '切换摄像头',
    cameraPermissionTitle: '需要相机权限',
    cameraPermissionSub: '允许 DiGo 打开相机拍摄留念，或从相册选择照片。',
    enableCameraBtn: '开启相机',
    pickFromGalleryBtn: '从相册选择',
    webNoCameraTitle: '无法连接相机',
    webNoCameraSub: '可点击左下角从相册选图，或点击右上角跳过。',
    cameraHint: '点击快门拍照 · 左下角可从相册选图',
    ratingHeading: '您的体验',
    noteHeading: '评价',
    optionalTag: '选填',
    notePlaceholder: '分享您对这处遗产的感受…',
    addPhotoLabel: '添加纪念照',
    cameraShort: '相机',
    galleryShort: '相册',
    aiScanBtn: '识别景点',
    aiScanning: '识别中…',
    aiUnmatched: '未能识别出匹配的遗产景点',
    aiOpenAudio: '立即收听讲解',
    saveCta: '完成打卡',
    savingCta: '正在保存…',
    galleryPermissionErr: '未获得相册访问权限，请在设置中开启。',
    galleryOpenErr: '无法打开相册，请重试。',
    cameraCaptureErr: '拍照失败，请重试或从相册选择。',
    visionReadErr: '无法读取图片数据进行识别。',
    ratingLabels: {
      1: '不满意',
      2: '一般',
      3: '还不错',
      4: '满意',
      5: '非常棒',
    },
  },
  ja: {
    skipPhoto: 'スキップ',
    retakeBtn: '撮り直す',
    reviewTitle: 'チェックイン',
    closeA11y: 'チェックインを閉じる',
    galleryA11y: 'ライブラリから選択',
    shutterA11y: '写真を撮影',
    flipA11y: 'カメラ切替',
    cameraPermissionTitle: 'カメラの許可が必要です',
    cameraPermissionSub:
      '撮影するにはカメラを許可するか、左下のライブラリから写真を選んでください。',
    enableCameraBtn: 'カメラを許可',
    pickFromGalleryBtn: 'ライブラリから選択',
    webNoCameraTitle: 'カメラに接続できません',
    webNoCameraSub:
      '左下のライブラリから写真を選ぶか、スキップしてください。',
    cameraHint: 'シャッターで撮影 · 左下から写真を選択',
    ratingHeading: '体験の評価',
    noteHeading: 'コメント',
    optionalTag: '任意',
    notePlaceholder: 'この遺産の感想をメモ…',
    addPhotoLabel: '写真を追加',
    cameraShort: 'カメラ',
    galleryShort: 'ライブラリ',
    aiScanBtn: 'スポット判定',
    aiScanning: '判定中…',
    aiUnmatched: '一致する遺産を特定できませんでした',
    aiOpenAudio: '音声ガイドを開く',
    saveCta: 'チェックイン完了',
    savingCta: '保存中…',
    galleryPermissionErr: '写真ライブラリへのアクセスが許可されていません。',
    galleryOpenErr: '写真ライブラリを開けませんでした。',
    cameraCaptureErr: '撮影できませんでした。再度お試しください。',
    visionReadErr: '画像データを読み取れませんでした。',
    ratingLabels: {
      1: '不満',
      2: 'やや不満',
      3: '普通',
      4: '満足',
      5: '最高',
    },
  },
};

interface WebVideoLike {
  srcObject: MediaStream | null;
  videoWidth: number;
  videoHeight: number;
  play?: () => Promise<void>;
}

export const PhotoCaptureModal: React.FC<PhotoCaptureModalProps> = ({
  visible = true,
  site,
  walkingDurationSeconds,
  walkingDistanceMeters,
  userLocation,
  selectedLanguage = 'vi',
  onClose,
  onOpenRecognizedSite,
  onSaveCheckIn,
}) => {
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const isDesktop = Platform.OS === 'web' && width >= 680;
  const copy = CHECKIN_COPY[selectedLanguage] || CHECKIN_COPY.vi;

  const siteName = (
    site.translations?.[selectedLanguage] || site.translations.vi
  ).name;
  const siteNameVi = site.translations.vi.name;

  // Step 1: 'camera' (opens directly!) -> Step 2: 'review' (rating + optional note)
  const [step, setStep] = useState<'camera' | 'review'>('camera');
  const [cameraFacing, setCameraFacing] = useState<CameraType>('back');
  const [isCapturing, setIsCapturing] = useState<boolean>(false);

  // Native expo-camera permission & ref
  const [nativeCameraPermission, requestNativeCameraPermission] =
    useCameraPermissions();
  const nativeCameraRef = useRef<CameraView | null>(null);
  const autoRequestedPermRef = useRef<boolean>(false);

  // Web live MediaDevices stream state & ref
  const webVideoRef = useRef<WebVideoLike | null>(null);
  const webStreamRef = useRef<MediaStream | null>(null);
  const [webCameraStatus, setWebCameraStatus] = useState<
    'loading' | 'ready' | 'unavailable'
  >('loading');

  // Captured / selected photo
  const [attachedPhotoUri, setAttachedPhotoUri] = useState<string | null>(null);
  const [capturedBase64, setCapturedBase64] = useState<string | null>(null);
  const [capturedMimeType, setCapturedMimeType] =
    useState<string>('image/jpeg');

  // Step 2: Rating & Optional Review
  const [reviewComment, setReviewComment] = useState<string>('');
  const [userRating, setUserRating] = useState<number>(5);

  // Optional Vision AI
  const [isScanningAi, setIsScanningAi] = useState<boolean>(false);
  const [visionResult, setVisionResult] =
    useState<VisionIdentifyResponse | null>(null);
  const [visionError, setVisionError] = useState<string | null>(null);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const stampLat = userLocation ? userLocation[0] : site.lat;
  const stampLng = userLocation ? userLocation[1] : site.lng;

  const stopWebCameraStream = useCallback(() => {
    if (webStreamRef.current) {
      try {
        webStreamRef.current.getTracks().forEach((track) => track.stop());
      } catch {
        // Ignore cleanup error
      }
      webStreamRef.current = null;
    }
    if (webVideoRef.current) {
      try {
        webVideoRef.current.srcObject = null;
      } catch {
        // Ignore
      }
    }
  }, []);

  // Reset to Step 1 (Camera) whenever modal opens
  useEffect(() => {
    if (visible) {
      setStep('camera');
      setAttachedPhotoUri(null);
      setCapturedBase64(null);
      setCapturedMimeType('image/jpeg');
      setReviewComment('');
      setUserRating(5);
      setVisionResult(null);
      setVisionError(null);
      setMediaError(null);
      setIsCapturing(false);
      autoRequestedPermRef.current = false;
    } else {
      stopWebCameraStream();
    }
  }, [site.id, visible, stopWebCameraStream]);

  // Auto-request native camera permission immediately when opening Step 1
  useEffect(() => {
    if (
      Platform.OS === 'web' ||
      !visible ||
      step !== 'camera' ||
      autoRequestedPermRef.current
    ) {
      return;
    }
    if (
      nativeCameraPermission &&
      !nativeCameraPermission.granted &&
      nativeCameraPermission.canAskAgain
    ) {
      autoRequestedPermRef.current = true;
      void requestNativeCameraPermission();
    }
  }, [
    visible,
    step,
    nativeCameraPermission,
    requestNativeCameraPermission,
  ]);

  // Start / Stop Web live webcam stream cleanly when on Step 1
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (!visible || step !== 'camera') {
      stopWebCameraStream();
      return;
    }

    let cancelled = false;
    setWebCameraStatus('loading');

    const startWebCamera = async () => {
      try {
        const nav = globalThis.navigator as
          | {
              mediaDevices?: {
                getUserMedia?: (
                  constraints: MediaStreamConstraints
                ) => Promise<MediaStream>;
              };
            }
          | undefined;

        if (!nav?.mediaDevices?.getUserMedia) {
          if (!cancelled) setWebCameraStatus('unavailable');
          return;
        }

        const facingConstraint =
          cameraFacing === 'back' ? 'environment' : 'user';
        let stream: MediaStream;
        try {
          stream = await nav.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingConstraint } },
            audio: false,
          });
        } catch {
          // Fallback to any available webcam on desktop
          stream = await nav.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        webStreamRef.current = stream;
        if (webVideoRef.current) {
          webVideoRef.current.srcObject = stream;
          void webVideoRef.current.play?.().catch(() => {});
        }
        setWebCameraStatus('ready');
      } catch {
        if (!cancelled) setWebCameraStatus('unavailable');
      }
    };

    void startWebCamera();

    return () => {
      cancelled = true;
      stopWebCameraStream();
    };
  }, [visible, step, cameraFacing, stopWebCameraStream]);

  // Ensure video ref attaches stream if mounted slightly after getUserMedia resolves
  const handleWebVideoRef = useCallback((node: unknown) => {
    const videoEl = node as WebVideoLike | null;
    webVideoRef.current = videoEl;
    if (videoEl && webStreamRef.current) {
      videoEl.srcObject = webStreamRef.current;
      void videoEl.play?.().catch(() => {});
    }
  }, []);

  const handleCloseModal = () => {
    Keyboard.dismiss();
    stopWebCameraStream();
    onClose();
  };

  const reviewSheetDrag = useSheetDragGesture({
    enabled: !isDesktop && visible && step === 'review',
    allowDragDown: true,
    allowDragUp: false,
    dismissOnSwipeDown: true,
    onSwipeDown: handleCloseModal,
    resetKey: `${visible}-${step}`,
  });

  // Capture photo from live viewfinder (Native CameraView OR Web video stream)
  const handleShutterCapture = async () => {
    if (isCapturing) return;
    setMediaError(null);
    setIsCapturing(true);
    try {
      if (Platform.OS === 'web') {
        const videoEl = webVideoRef.current;
        const doc = (
          globalThis as unknown as {
            document?: {
              createElement: (tag: string) => {
                width: number;
                height: number;
                getContext: (type: string) => {
                  drawImage: (
                    img: unknown,
                    x: number,
                    y: number,
                    w: number,
                    h: number
                  ) => void;
                } | null;
                toDataURL: (mime: string, quality: number) => string;
              };
            };
          }
        ).document;

        if (
          webCameraStatus === 'ready' &&
          videoEl &&
          videoEl.videoWidth > 0 &&
          videoEl.videoHeight > 0 &&
          doc
        ) {
          const canvas = doc.createElement('canvas');
          const maxEdge = 1280;
          const scale = Math.min(
            1,
            maxEdge / Math.max(videoEl.videoWidth, videoEl.videoHeight)
          );
          canvas.width = Math.max(1, Math.round(videoEl.videoWidth * scale));
          canvas.height = Math.max(1, Math.round(videoEl.videoHeight * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            const match = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl);
            setAttachedPhotoUri(dataUrl);
            setCapturedMimeType(match?.[1] || 'image/jpeg');
            setCapturedBase64(match?.[2] || null);
            setVisionResult(null);
            setVisionError(null);
            stopWebCameraStream();
            setStep('review');
            return;
          }
        }
        // If web camera isn't available, open gallery picker seamlessly
        await handlePickFromGallery();
        return;
      }

      if (nativeCameraRef.current) {
        const photo = await nativeCameraRef.current.takePictureAsync({
          quality: 0.72,
          base64: true,
        });
        if (photo?.uri) {
          setAttachedPhotoUri(photo.uri);
          setCapturedBase64(photo.base64 ?? null);
          setCapturedMimeType('image/jpeg');
          setVisionResult(null);
          setVisionError(null);
          setStep('review');
          return;
        }
      }

      setMediaError(copy.cameraCaptureErr);
    } catch {
      setMediaError(copy.cameraCaptureErr);
    } finally {
      setIsCapturing(false);
    }
  };

  // Pick from device Gallery (bottom-left button on Camera OR inline on Review)
  const handlePickFromGallery = async () => {
    setMediaError(null);
    try {
      if (Platform.OS !== 'web') {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          setMediaError(copy.galleryPermissionErr);
          return;
        }
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.72,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];
        const mime = asset.mimeType || 'image/jpeg';
        setCapturedMimeType(mime);
        setCapturedBase64(asset.base64 ?? null);
        setVisionResult(null);
        setVisionError(null);
        if (Platform.OS === 'web' && asset.base64) {
          setAttachedPhotoUri(`data:${mime};base64,${asset.base64}`);
        } else if (asset.uri) {
          setAttachedPhotoUri(asset.uri);
        }
        stopWebCameraStream();
        setStep('review');
      }
    } catch {
      setMediaError(copy.galleryOpenErr);
    }
  };

  const handleRemoveAttachedPhoto = () => {
    setAttachedPhotoUri(null);
    setCapturedBase64(null);
    setVisionResult(null);
    setVisionError(null);
  };

  const handleScanVisionAi = async () => {
    if (isScanningAi || !attachedPhotoUri) return;
    setIsScanningAi(true);
    setVisionError(null);
    try {
      let base64Payload = capturedBase64 || '';
      let mimeType = capturedMimeType || 'image/jpeg';

      if (!base64Payload && attachedPhotoUri.startsWith('data:')) {
        const match = /^data:([^;]+);base64,(.+)$/s.exec(attachedPhotoUri);
        if (match) {
          mimeType = match[1] || 'image/jpeg';
          base64Payload = match[2];
        }
      }

      if (!base64Payload) {
        setVisionError(copy.visionReadErr);
        return;
      }

      const res = await identifyHeritageFromImage({
        image_base64: base64Payload,
        mime_type: mimeType,
        lat: stampLat,
        lng: stampLng,
        language: selectedLanguage,
      });

      if (res.ok) {
        setVisionResult(res.data);
      } else {
        setVisionError(res.error);
      }
    } finally {
      setIsScanningAi(false);
    }
  };

  const handleConfirmSave = async () => {
    if (isSaving) return;
    Keyboard.dismiss();
    setIsSaving(true);
    try {
      const cleanComment = reviewComment.trim();
      const safeDurationSeconds = Math.max(
        60,
        Math.round(walkingDurationSeconds || 300)
      );
      const safeDistanceMeters = Math.max(
        100,
        Math.round(walkingDistanceMeters || 500)
      );

      const photo: CapturedPhoto = {
        id: `photo-${Date.now()}`,
        siteId: site.id,
        siteName: siteNameVi,
        dataUrl: attachedPhotoUri || site.coverImage,
        takenAt: new Date().toISOString(),
        caption: cleanComment || siteNameVi,
        lat: stampLat,
        lng: stampLng,
        walkingDurationSecondsAtCapture: safeDurationSeconds,
      };

      await onSaveCheckIn({
        photo,
        userNote: cleanComment,
        userRating,
        walkingDurationSeconds: safeDurationSeconds,
        walkingDistanceMeters: safeDistanceMeters,
        imageBase64: attachedPhotoUri ? capturedBase64 : null,
        mimeType: capturedMimeType,
        visionDetectedSiteId: visionResult?.matched_site_id ?? null,
        visionConfidence: visionResult?.confidence ?? null,
      });
      stopWebCameraStream();
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  if (!visible) return null;

  const isNativeCameraReady =
    Platform.OS !== 'web' && Boolean(nativeCameraPermission?.granted);

  // =========================================================================
  // STEP 1: Full-Bleed Live Camera (Gallery Bottom-Left · Shutter · Flip)
  // =========================================================================
  const cameraView = (
    <View style={styles.cameraRoot}>
      {/* Live Camera Preview Layer */}
      {Platform.OS === 'web' ? (
        <View style={styles.cameraCanvas}>
          {webCameraStatus === 'ready' ? (
            React.createElement('video', {
              ref: handleWebVideoRef,
              autoPlay: true,
              playsInline: true,
              muted: true,
              style: {
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                transform: cameraFacing === 'front' ? 'scaleX(-1)' : 'none',
              },
            })
          ) : webCameraStatus === 'loading' ? (
            <View style={styles.cameraFallbackCenter}>
              <ActivityIndicator size="large" color={COLORS.white} />
            </View>
          ) : (
            <View style={styles.cameraFallbackCenter}>
              <View style={styles.cameraFallbackIconWrap}>
                <Camera size={28} color="rgba(255,255,255,0.85)" strokeWidth={1.7} />
              </View>
              <Text style={styles.cameraFallbackTitle}>
                {copy.webNoCameraTitle}
              </Text>
              <Text style={styles.cameraFallbackSub}>
                {copy.webNoCameraSub}
              </Text>
              <TouchableOpacity
                onPress={handlePickFromGallery}
                style={styles.cameraFallbackBtn}
                activeOpacity={0.85}
              >
                <ImagePlus size={16} color={COLORS.ink} strokeWidth={2} />
                <Text style={styles.cameraFallbackBtnText}>
                  {copy.pickFromGalleryBtn}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      ) : isNativeCameraReady ? (
        <CameraView
          ref={nativeCameraRef}
          style={styles.cameraCanvas}
          facing={cameraFacing}
        />
      ) : (
        <View style={styles.cameraFallbackCenter}>
          <View style={styles.cameraFallbackIconWrap}>
            <Camera size={28} color="rgba(255,255,255,0.85)" strokeWidth={1.7} />
          </View>
          <Text style={styles.cameraFallbackTitle}>
            {copy.cameraPermissionTitle}
          </Text>
          <Text style={styles.cameraFallbackSub}>
            {copy.cameraPermissionSub}
          </Text>
          <View style={styles.permissionActionsRow}>
            <TouchableOpacity
              onPress={() => void requestNativeCameraPermission()}
              style={styles.cameraFallbackBtn}
              activeOpacity={0.85}
            >
              <Camera size={15} color={COLORS.ink} strokeWidth={2} />
              <Text style={styles.cameraFallbackBtnText}>
                {copy.enableCameraBtn}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {/* Floating Top Bar: Close (Left) · Site Pill (Center) · Skip (Right) */}
      <View
        style={[
          styles.cameraTopBar,
          { paddingTop: Platform.OS === 'web' ? 16 : Math.max(insets.top, 12) },
        ]}
      >
        <TouchableOpacity
          onPress={handleCloseModal}
          style={styles.cameraGlassCircle}
          accessibilityLabel={copy.closeA11y}
          activeOpacity={0.78}
        >
          <X size={20} color={COLORS.white} strokeWidth={2.2} />
        </TouchableOpacity>

        <View style={styles.cameraSitePill}>
          <MapPin size={12} color={COLORS.white} strokeWidth={2.2} />
          <Text style={styles.cameraSitePillText} numberOfLines={1}>
            {siteName}
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => {
            stopWebCameraStream();
            setStep('review');
          }}
          style={styles.cameraSkipPill}
          activeOpacity={0.78}
        >
          <Text style={styles.cameraSkipText}>{copy.skipPhoto}</Text>
        </TouchableOpacity>
      </View>

      {/* Error Toast on Camera if any */}
      {mediaError ? (
        <View style={styles.cameraErrorWrap}>
          <Text style={styles.cameraErrorText}>{mediaError}</Text>
        </View>
      ) : null}

      {/* Floating Bottom Controls: Gallery (Bottom-Left) · Shutter (Center) · Flip (Right) */}
      <View
        style={[
          styles.cameraBottomBar,
          {
            paddingBottom:
              Platform.OS === 'web' ? 28 : Math.max(insets.bottom, 22) + 8,
          },
        ]}
      >
        <Text style={styles.cameraHintText}>{copy.cameraHint}</Text>

        <View style={styles.cameraControlsRow}>
          {/* Bottom-Left: Gallery Button */}
          <TouchableOpacity
            onPress={handlePickFromGallery}
            style={styles.cameraGalleryBtn}
            accessibilityLabel={copy.galleryA11y}
            activeOpacity={0.8}
          >
            <ImagePlus size={22} color={COLORS.white} strokeWidth={1.9} />
          </TouchableOpacity>

          {/* Bottom-Center: Iconic Apple Shutter */}
          <TouchableOpacity
            onPress={handleShutterCapture}
            disabled={isCapturing}
            style={styles.shutterOuter}
            accessibilityLabel={copy.shutterA11y}
            activeOpacity={0.82}
          >
            <View style={styles.shutterInner}>
              {isCapturing ? (
                <ActivityIndicator size="small" color={COLORS.ink} />
              ) : null}
            </View>
          </TouchableOpacity>

          {/* Bottom-Right: Flip Camera */}
          <TouchableOpacity
            onPress={() =>
              setCameraFacing((prev) => (prev === 'back' ? 'front' : 'back'))
            }
            style={styles.cameraGlassCircleLg}
            accessibilityLabel={copy.flipA11y}
            activeOpacity={0.8}
          >
            <RefreshCw size={20} color={COLORS.white} strokeWidth={2} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );

  // =========================================================================
  // STEP 2: Minimalist Apple Rating & Optional Review Sheet
  // =========================================================================
  const reviewView = (
    <View
      style={[
        styles.reviewBackdrop,
        isDesktop ? styles.reviewBackdropDesktop : styles.reviewBackdropMobile,
      ]}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleCloseModal}
        accessibilityLabel={copy.closeA11y}
      />

      <KeyboardAvoidingView
        style={isDesktop ? styles.reviewKbdDesktop : styles.reviewKbdMobile}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Animated.View
          style={[
            styles.reviewSheet,
            isDesktop
              ? styles.reviewSheetDesktop
              : [
                  styles.reviewSheetMobile,
                  { paddingBottom: Math.max(insets.bottom, 12) },
                  reviewSheetDrag.animatedSheetStyle,
                ],
          ]}
        >
          {!isDesktop && (
            <View
              {...reviewSheetDrag.panHandlers}
              style={[styles.grabberWrap, reviewSheetDrag.grabberWebStyle]}
              accessibilityRole="adjustable"
              accessibilityLabel={copy.closeA11y}
            >
              <View style={styles.grabber} />
            </View>
          )}

          {/* Clean Flat Header */}
          <View style={styles.reviewHeader}>
            <TouchableOpacity
              onPress={() => setStep('camera')}
              style={styles.retakeBtn}
              activeOpacity={0.72}
            >
              <ChevronLeft
                size={18}
                color={COLORS.accentDeep}
                strokeWidth={2.2}
              />
              <Text style={styles.retakeBtnText}>{copy.retakeBtn}</Text>
            </TouchableOpacity>

            <Text style={styles.reviewHeaderTitle} numberOfLines={1}>
              {copy.reviewTitle}
            </Text>

            <TouchableOpacity
              onPress={handleCloseModal}
              style={styles.reviewCloseBtn}
              accessibilityLabel={copy.closeA11y}
              activeOpacity={0.75}
            >
              <X size={16} color={COLORS.inkSecondary} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.reviewScroll}
            contentContainerStyle={styles.reviewScrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Site Name Row */}
            <View style={styles.reviewSiteRow}>
              <MapPin size={13.5} color={COLORS.accentDeep} strokeWidth={2.1} />
              <Text style={styles.reviewSiteName} numberOfLines={1}>
                {siteName}
              </Text>
            </View>

            {/* Photo Preview OR Compact Add-Photo Strip */}
            {attachedPhotoUri ? (
              <View style={styles.photoPreviewBlock}>
                <View style={styles.photoPreviewFrame}>
                  <Image
                    source={{ uri: attachedPhotoUri }}
                    style={styles.photoPreviewImage}
                    resizeMode="cover"
                  />

                  <TouchableOpacity
                    onPress={handleRemoveAttachedPhoto}
                    style={styles.photoRemoveBtn}
                    activeOpacity={0.8}
                    accessibilityLabel={copy.closeA11y}
                  >
                    <X size={14} color={COLORS.white} strokeWidth={2.4} />
                  </TouchableOpacity>

                  {/* Compact Subtle Vision AI Pill on Bottom-Left of Photo */}
                  <TouchableOpacity
                    onPress={handleScanVisionAi}
                    disabled={isScanningAi}
                    style={styles.photoAiPill}
                    activeOpacity={0.85}
                  >
                    {isScanningAi ? (
                      <ActivityIndicator size="small" color={COLORS.white} />
                    ) : (
                      <ScanEye size={13} color={COLORS.white} strokeWidth={2.1} />
                    )}
                    <Text style={styles.photoAiPillText}>
                      {isScanningAi ? copy.aiScanning : copy.aiScanBtn}
                    </Text>
                  </TouchableOpacity>
                </View>

                {visionError ? (
                  <Text style={styles.inlineErrText}>{visionError}</Text>
                ) : null}

                {visionResult && (
                  <View style={styles.visionStrip}>
                    <View style={styles.visionStripTop}>
                      <Text style={styles.visionSiteText} numberOfLines={1}>
                        {visionResult.matched_site_name || copy.aiUnmatched}
                      </Text>
                      <Text style={styles.visionConfText}>
                        {Math.round(visionResult.confidence * 100)}%
                      </Text>
                    </View>
                    {visionResult.matched_site_id && onOpenRecognizedSite && (
                      <TouchableOpacity
                        onPress={() => {
                          const targetId = visionResult.matched_site_id;
                          if (targetId) {
                            handleCloseModal();
                            onOpenRecognizedSite(targetId);
                          }
                        }}
                        style={styles.visionAudioLink}
                        activeOpacity={0.78}
                      >
                        <Headphones
                          size={13}
                          color={COLORS.accentDeep}
                          strokeWidth={2.1}
                        />
                        <Text style={styles.visionAudioLinkText}>
                          {copy.aiOpenAudio}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            ) : (
              <View style={styles.addPhotoStrip}>
                <Text style={styles.addPhotoLabel}>{copy.addPhotoLabel}</Text>
                <View style={styles.addPhotoActions}>
                  <TouchableOpacity
                    onPress={() => setStep('camera')}
                    style={styles.addPhotoChip}
                    activeOpacity={0.8}
                  >
                    <Camera size={13.5} color={COLORS.ink} strokeWidth={2} />
                    <Text style={styles.addPhotoChipText}>
                      {copy.cameraShort}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handlePickFromGallery}
                    style={styles.addPhotoChip}
                    activeOpacity={0.8}
                  >
                    <ImagePlus size={13.5} color={COLORS.ink} strokeWidth={2} />
                    <Text style={styles.addPhotoChipText}>
                      {copy.galleryShort}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Flat Star Rating */}
            <View style={styles.ratingSection}>
              <Text style={styles.sectionHeading}>{copy.ratingHeading}</Text>
              <View style={styles.starsRow}>
                {[1, 2, 3, 4, 5].map((star) => {
                  const filled = star <= userRating;
                  return (
                    <TouchableOpacity
                      key={star}
                      onPress={() => setUserRating(star)}
                      style={styles.starTap}
                      activeOpacity={0.7}
                      accessibilityLabel={`${star}/5`}
                    >
                      <Star
                        size={34}
                        color={filled ? COLORS.amberStar : COLORS.borderStrong}
                        fill={filled ? COLORS.amberStar : 'transparent'}
                        strokeWidth={1.7}
                      />
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={styles.ratingLabel}>
                {copy.ratingLabels[userRating] || ''}
              </Text>
            </View>

            {/* Optional Review Input */}
            <View style={styles.noteSection}>
              <View style={styles.noteLabelRow}>
                <Text style={styles.sectionHeading}>{copy.noteHeading}</Text>
                <Text style={styles.optionalTag}>{copy.optionalTag}</Text>
              </View>
              <TextInput
                value={reviewComment}
                onChangeText={setReviewComment}
                placeholder={copy.notePlaceholder}
                placeholderTextColor={COLORS.inkMuted}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                style={styles.noteInput}
              />
            </View>
          </ScrollView>

          {/* Pinned Bottom Primary CTA */}
          <View style={styles.reviewFooter}>
            <TouchableOpacity
              onPress={handleConfirmSave}
              disabled={isSaving}
              style={[styles.saveBtn, isSaving && styles.saveBtnDisabled]}
              activeOpacity={0.85}
            >
              {isSaving ? (
                <ActivityIndicator size="small" color={COLORS.onAccent} />
              ) : (
                <Check size={16} color={COLORS.onAccent} strokeWidth={2.4} />
              )}
              <Text style={styles.saveBtnText}>
                {isSaving ? copy.savingCta : copy.saveCta}
              </Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
  );

  const activeContent = step === 'camera' ? cameraView : reviewView;

  if (Platform.OS === 'web') {
    return <View style={styles.webFixedPortal}>{activeContent}</View>;
  }

  return (
    <Modal
      visible={visible}
      transparent={step === 'review'}
      animationType={step === 'camera' ? 'fade' : 'slide'}
      presentationStyle={step === 'camera' ? 'fullScreen' : 'overFullScreen'}
      onRequestClose={handleCloseModal}
    >
      {activeContent}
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
  // --- Step 1: Full-Bleed Live Camera ---
  cameraRoot: {
    flex: 1,
    backgroundColor: '#0B0F0E',
    position: 'relative',
  },
  cameraCanvas: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#0B0F0E',
  },
  cameraFallbackCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 10,
    backgroundColor: '#111615',
  },
  cameraFallbackIconWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  cameraFallbackTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: COLORS.white,
    textAlign: 'center',
  },
  cameraFallbackSub: {
    fontSize: 13.5,
    lineHeight: 19,
    color: 'rgba(255, 255, 255, 0.7)',
    textAlign: 'center',
    maxWidth: 300,
  },
  permissionActionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
  },
  cameraFallbackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.white,
  },
  cameraFallbackBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  cameraTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    gap: 10,
  },
  cameraGlassCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraSitePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    maxWidth: 240,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
  },
  cameraSitePillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.white,
    flexShrink: 1,
  },
  cameraSkipPill: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  cameraSkipText: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.white,
  },
  cameraErrorWrap: {
    position: 'absolute',
    bottom: 168,
    left: 24,
    right: 24,
    alignItems: 'center',
  },
  cameraErrorText: {
    fontSize: 12.5,
    color: COLORS.white,
    textAlign: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.68)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: RADII.pill,
    overflow: 'hidden',
  },
  cameraBottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 28,
    paddingTop: 18,
    gap: 18,
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.38)',
  },
  cameraHintText: {
    fontSize: 12,
    fontWeight: '500',
    color: 'rgba(255, 255, 255, 0.78)',
    textAlign: 'center',
  },
  cameraControlsRow: {
    width: '100%',
    maxWidth: 340,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cameraGalleryBtn: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  shutterInner: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: COLORS.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraGlassCircleLg: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },

  // --- Step 2: Apple Rating & Optional Review Sheet ---
  reviewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 20, 0.42)',
    ...(Platform.OS === 'web'
      ? ({
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
        } as object)
      : {}),
  },
  reviewBackdropDesktop: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  reviewBackdropMobile: {
    justifyContent: 'flex-end',
  },
  reviewKbdDesktop: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '88%',
  },
  reviewKbdMobile: {
    width: '100%',
    maxHeight: '90%',
  },
  reviewSheet: {
    backgroundColor: COLORS.surface,
    overflow: 'hidden',
    ...SHADOWS.floating,
  },
  reviewSheetDesktop: {
    width: '100%',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  reviewSheetMobile: {
    width: '100%',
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
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.hairline,
    gap: 8,
  },
  retakeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingVertical: 4,
    paddingRight: 4,
  },
  retakeBtnText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  reviewHeaderTitle: {
    flex: 1,
    textAlign: 'center',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: -0.2,
    color: COLORS.ink,
  },
  reviewCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: COLORS.surfaceMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reviewScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  reviewScrollContent: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 18,
    gap: 16,
  },
  reviewSiteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  reviewSiteName: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '600',
    color: COLORS.accentDeep,
  },
  photoPreviewBlock: {
    gap: 8,
  },
  photoPreviewFrame: {
    width: '100%',
    height: 188,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: COLORS.surfaceMuted,
    position: 'relative',
  },
  photoPreviewImage: {
    width: '100%',
    height: '100%',
  },
  photoRemoveBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoAiPill: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6.5,
    borderRadius: RADII.pill,
    backgroundColor: 'rgba(15, 23, 20, 0.68)',
  },
  photoAiPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.white,
  },
  inlineErrText: {
    fontSize: 12,
    color: COLORS.amber,
  },
  visionStrip: {
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 6,
  },
  visionStripTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  visionSiteText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.ink,
  },
  visionConfText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.accentDeep,
    fontVariant: ['tabular-nums'],
  },
  visionAudioLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    alignSelf: 'flex-start',
  },
  visionAudioLinkText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  addPhotoStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingHorizontal: 13,
    paddingVertical: 10,
  },
  addPhotoLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  addPhotoActions: {
    flexDirection: 'row',
    gap: 7,
  },
  addPhotoChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
  },
  addPhotoChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: COLORS.ink,
  },
  ratingSection: {
    alignItems: 'center',
    gap: 6,
    paddingVertical: 4,
  },
  sectionHeading: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  starTap: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ratingLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  noteSection: {
    gap: 8,
  },
  noteLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  optionalTag: {
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  noteInput: {
    backgroundColor: COLORS.bg,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 88,
    fontSize: 14,
    lineHeight: 20,
    color: COLORS.ink,
  },
  reviewFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    borderTopWidth: 1,
    borderTopColor: COLORS.hairline,
    backgroundColor: COLORS.surface,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 48,
    borderRadius: 14,
    backgroundColor: COLORS.accent,
  },
  saveBtnDisabled: {
    opacity: 0.65,
  },
  saveBtnText: {
    color: COLORS.onAccent,
    fontSize: 14.5,
    fontWeight: '700',
  },
});
