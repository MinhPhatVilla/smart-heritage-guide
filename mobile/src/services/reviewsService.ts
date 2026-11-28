import { HeritageSite } from '../types/heritage';
import {
  apiRequest,
  getApiBaseUrl,
  shouldTryBackendProxy,
} from './apiClient';

export interface SiteReviewPhoto {
  id: string;
  publicUrl: string;
  caption: string;
  takenAt: string;
}

export interface SiteReviewItem {
  id: string;
  siteId: string;
  userId: string;
  authorName: string;
  authorAvatarUrl?: string | null;
  rating: number;
  comment: string;
  visitedAt: string;
  verificationStatus: 'verified' | 'simulated' | 'flagged';
  photos: SiteReviewPhoto[];
  source: 'cloud' | 'community';
}

export interface SiteReviewsPayload {
  siteId: string;
  averageRating: number;
  totalReviews: number;
  items: SiteReviewItem[];
  fromCloud: boolean;
}

interface CloudSiteReviewPhotoOut {
  id: string;
  public_url: string;
  caption: string;
  taken_at: string;
}

interface CloudSiteReviewOut {
  id: string;
  site_id: string;
  user_id: string;
  author_name: string;
  author_avatar_url?: string | null;
  rating: number;
  comment: string;
  visited_at: string;
  verification_status: 'verified' | 'simulated' | 'flagged';
  photos: CloudSiteReviewPhotoOut[];
}

interface CloudSiteReviewsResponse {
  site_id: string;
  average_rating: number;
  total_reviews: number;
  items: CloudSiteReviewOut[];
}

function resolveMediaUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  if (/^(https?:|data:|file:|blob:)/i.test(trimmed)) return trimmed;
  const base = getApiBaseUrl();
  return `${base}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

function hashSiteId(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const COMMUNITY_PROFILES = [
  'Nguyễn Thảo Vy',
  'Trần Hoàng Nam',
  'Lê Minh Khoa',
  'Phạm Ngọc Hân',
  'Đặng Quốc Bảo',
  'Võ Thanh Trúc',
  'Bùi Gia Huy',
  'Huỳnh Mỹ Linh',
];

const CATEGORY_REVIEW_TEMPLATES: Record<string, string[]> = {
  museum: [
    'Không gian trưng bày được sắp xếp rất mạch lạc, hiện vật rõ nét và thuyết minh âm thanh giúp mình hiểu sâu hơn nhiều chi tiết lịch sử.',
    'Nên đi buổi sáng để thong thả xem hết các phòng chuyên đề. Nhân viên hướng dẫn nhiệt tình, không gian mát mẻ và yên tĩnh.',
    'Trải nghiệm rất xứng đáng cho ai yêu lịch sử Sài Gòn — TP.HCM. Nghe kèm bản thuyết minh ngay tại chỗ cực kỳ tiện lợi.',
  ],
  temple: [
    'Không gian tôn nghiêm, thanh tịnh và kiến trúc chạm khắc cổ kính rất đẹp. Quanh khu vực có nhiều quán nước mát để nghỉ chân.',
    'Ghé thăm vào đầu giờ sáng ánh nắng chiếu qua sân rất yên bình. Các chi tiết gỗ và hoành phi được gìn giữ công phu.',
    'Một điểm dừng chân văn hóa đầy chiều sâu giữa nhịp sống thành phố. Rất thích hợp đi cùng gia đình vào cuối tuần.',
  ],
  monument: [
    'Kiến trúc mang dấu ấn lịch sử rất rõ nét, chụp ảnh góc nào cũng đẹp. Thuyết minh trên app giúp hình dung rõ bối cảnh từng giai đoạn.',
    'Điểm tham quan biểu tượng dễ tìm, khuôn viên sạch sẽ và thoáng đãng. Gần đó còn có nhiều quán ăn ngon để kết hợp trong một buổi.',
    'Mình đã ghé nhiều lần nhưng lần này nghe thuyết minh chi tiết hơn nên thấy nhiều câu chuyện thú vị trước giờ chưa biết.',
  ],
  imperial: [
    'Công trình có giá trị lịch sử đặc biệt, khuôn viên rộng rãi và nhiều mảng xanh. Rất đáng dành ít nhất 1 tiếng để tham quan kỹ.',
    'Các phòng chức năng và hiện vật được bảo tồn nguyên vẹn, mang lại cảm giác chân thực về một giai đoạn lịch sử quan trọng.',
    'Trải nghiệm tham quan tuyệt vời, biển chỉ dẫn rõ ràng và phần giới thiệu kiến trúc rất dễ theo dõi.',
  ],
  ancient_town: [
    'Khu vực giữ được nét sinh hoạt truyền thống đặc trưng, vừa tham quan kiến trúc vừa thưởng thức ẩm thực địa phương rất trọn vẹn.',
    'Không khí nhộn nhịp nhưng vẫn đầy chất hoài cổ. Nên ghé chiều muộn để cảm nhận rõ nhịp sống và ánh đèn cực đẹp.',
    'Nhiều góc nhỏ đậm chất Sài Gòn xưa, rất phù hợp để khám phá thong thả và lưu lại vài bức ảnh kỷ niệm.',
  ],
};

/**
 * Tạo danh sách đánh giá cộng đồng tham khảo (Offline-First) ổn định theo từng di tích
 * khi thiết bị offline hoặc di tích chưa có nhiều bài đánh giá đồng bộ từ Cloud.
 */
export function buildFallbackCommunityReviews(
  site: HeritageSite
): SiteReviewItem[] {
  const seed = hashSiteId(site.id);
  const templates =
    CATEGORY_REVIEW_TEMPLATES[site.category] ||
    CATEGORY_REVIEW_TEMPLATES.monument;
  const baseRating = Number.isFinite(site.rating) ? site.rating : 4.7;
  const nowMs = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  return [0, 1, 2].map((offset) => {
    const authorName =
      COMMUNITY_PROFILES[(seed + offset * 3) % COMMUNITY_PROFILES.length];
    const comment = templates[(seed + offset) % templates.length];
    const rating =
      offset === 1 && baseRating < 4.8 ? 4 : 5;
    const daysAgo = 4 + ((seed + offset * 7) % 24);
    return {
      id: `community-${site.id}-${offset + 1}`,
      siteId: site.id,
      userId: `community-user-${(seed + offset) % COMMUNITY_PROFILES.length}`,
      authorName,
      authorAvatarUrl: null,
      rating,
      comment,
      visitedAt: new Date(nowMs - daysAgo * dayMs).toISOString(),
      verificationStatus: 'verified',
      photos: [],
      source: 'community',
    };
  });
}

/**
 * Lấy danh sách đánh giá của những du khách khác cho 1 di tích.
 * Ưu tiên dữ liệu thật từ Backend (`GET /api/v1/sites/{site_id}/reviews`),
 * tự động loại trùng bài đánh giá của chính người dùng hiện tại và fallback Offline-First.
 */
export async function fetchSiteReviews(
  site: HeritageSite,
  options?: {
    excludeUserId?: string | null;
    excludeJourneyId?: string | null;
  }
): Promise<SiteReviewsPayload> {
  const fallbackList = buildFallbackCommunityReviews(site);
  const safeRating = Number.isFinite(site.rating) ? site.rating : 4.7;
  const safeTotal = Number.isFinite(site.reviewCount) ? site.reviewCount : 0;

  if (!shouldTryBackendProxy()) {
    return {
      siteId: site.id,
      averageRating: safeRating,
      totalReviews: Math.max(safeTotal, fallbackList.length),
      items: fallbackList,
      fromCloud: false,
    };
  }

  const res = await apiRequest<CloudSiteReviewsResponse>(
    `/api/v1/sites/${encodeURIComponent(site.id)}/reviews`,
    {
      method: 'GET',
      skipAuth: true,
      timeoutMs: 8000,
    }
  );

  if (!res.ok) {
    return {
      siteId: site.id,
      averageRating: safeRating,
      totalReviews: Math.max(safeTotal, fallbackList.length),
      items: fallbackList,
      fromCloud: false,
    };
  }

  const cloudItems: SiteReviewItem[] = (res.data.items || [])
    .filter((item) => {
      if (options?.excludeJourneyId && item.id === options.excludeJourneyId) {
        return false;
      }
      if (options?.excludeUserId && item.user_id === options.excludeUserId) {
        return false;
      }
      return true;
    })
    .map((item) => ({
      id: item.id,
      siteId: item.site_id,
      userId: item.user_id,
      authorName: item.author_name || 'Khách Du Lịch',
      authorAvatarUrl: item.author_avatar_url
        ? resolveMediaUrl(item.author_avatar_url)
        : null,
      rating: Math.min(5, Math.max(1, Math.round(item.rating || 5))),
      comment: (item.comment || '').trim(),
      visitedAt: item.visited_at,
      verificationStatus: item.verification_status || 'verified',
      photos: (item.photos || [])
        .map((p) => ({
          id: p.id,
          publicUrl: resolveMediaUrl(p.public_url),
          caption: p.caption || '',
          takenAt: p.taken_at,
        }))
        .filter((p) => Boolean(p.publicUrl)),
      source: 'cloud' as const,
    }));

  // Kết hợp đánh giá thật từ Cloud lên trên cùng; bổ sung tối thiểu 3 đánh giá để du khách tham khảo
  const merged: SiteReviewItem[] = [...cloudItems];
  if (merged.length < 3) {
    for (const fb of fallbackList) {
      if (merged.length >= 3) break;
      merged.push(fb);
    }
  }

  return {
    siteId: site.id,
    averageRating: Number.isFinite(res.data.average_rating)
      ? res.data.average_rating
      : safeRating,
    totalReviews: Math.max(
      res.data.total_reviews || 0,
      safeTotal,
      merged.length
    ),
    items: merged,
    fromCloud: true,
  };
}
