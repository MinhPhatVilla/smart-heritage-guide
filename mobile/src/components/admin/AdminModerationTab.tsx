import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Flag,
  MessageSquare,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Users,
  X,
} from 'lucide-react-native';
import {
  AdminReviewItem,
  AdminUserItem,
  deleteAdminReview,
  fetchAdminReviews,
  fetchAdminUsers,
  updateAdminReview,
  updateAdminUserRole,
} from '../../services/adminService';
import { resolveBackendAssetUrl } from '../../services/apiClient';
import { ADMIN_SANS_FONT, COLORS, RADII, SHADOWS, SPACING } from '../../theme';

export interface AdminModerationTabProps {
  currentUserId?: string | null;
  onNotify: (message: string) => void;
}

type ModerationSection = 'reviews' | 'users';
type ReviewStatusFilter = 'all' | 'verified' | 'pending' | 'flagged' | 'hidden';
type UserRoleFilter = 'all' | 'user' | 'editor' | 'admin';

const REVIEW_STATUS_OPTIONS: Array<{ id: ReviewStatusFilter; label: string }> = [
  { id: 'all', label: 'Tất cả đánh giá' },
  { id: 'verified', label: 'Đã xác thực' },
  { id: 'pending', label: 'Chờ duyệt / Mô phỏng' },
  { id: 'flagged', label: 'Bị gắn cờ' },
  { id: 'hidden', label: 'Đã ẩn' },
];

const USER_ROLE_OPTIONS: Array<{ id: UserRoleFilter; label: string }> = [
  { id: 'all', label: 'Tất cả vai trò' },
  { id: 'admin', label: 'Quản trị viên' },
  { id: 'editor', label: 'Biên tập viên' },
  { id: 'user', label: 'Du khách' },
];

const ROLE_CHOICES: Array<{
  id: 'user' | 'editor' | 'admin';
  label: string;
}> = [
  { id: 'user', label: 'Du khách' },
  { id: 'editor', label: 'Biên tập viên' },
  { id: 'admin', label: 'Quản trị viên' },
];

function getRoleLabel(role: string): string {
  if (role === 'admin') return 'Quản trị viên';
  if (role === 'editor') return 'Biên tập viên';
  return 'Du khách';
}

function getReviewStatusMeta(item: AdminReviewItem): {
  label: string;
  bg: string;
  color: string;
} {
  if (item.is_hidden) {
    return { label: 'Đã ẩn', bg: COLORS.surfaceMuted, color: COLORS.inkMuted };
  }
  if (item.verification_status === 'flagged') {
    return { label: 'Bị gắn cờ', bg: COLORS.dangerBg, color: COLORS.danger };
  }
  if (item.verification_status === 'verified') {
    return { label: 'Đã xác thực', bg: COLORS.visitedBg, color: COLORS.visited };
  }
  return { label: 'Chờ duyệt', bg: COLORS.amberBg, color: COLORS.amber };
}

function formatDateVi(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

export const AdminModerationTab: React.FC<AdminModerationTabProps> = ({
  currentUserId,
  onNotify,
}) => {
  const [section, setSection] = useState<ModerationSection>('reviews');

  // Reviews state
  const [reviews, setReviews] = useState<AdminReviewItem[]>([]);
  const [reviewQuery, setReviewQuery] = useState<string>('');
  const [reviewStatus, setReviewStatus] = useState<ReviewStatusFilter>('all');
  const [isLoadingReviews, setIsLoadingReviews] = useState<boolean>(false);
  const [reviewsError, setReviewsError] = useState<string | null>(null);
  const [busyReviewId, setBusyReviewId] = useState<string | null>(null);
  const [pendingDeleteReview, setPendingDeleteReview] =
    useState<AdminReviewItem | null>(null);

  // Users state
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [userQuery, setUserQuery] = useState<string>('');
  const [userRoleFilter, setUserRoleFilter] = useState<UserRoleFilter>('all');
  const [isLoadingUsers, setIsLoadingUsers] = useState<boolean>(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [pendingRoleChange, setPendingRoleChange] = useState<{
    user: AdminUserItem;
    nextRole: 'user' | 'editor' | 'admin';
  } | null>(null);

  const [filterDropdownOpen, setFilterDropdownOpen] = useState<boolean>(false);

  const loadReviews = useCallback(async () => {
    setIsLoadingReviews(true);
    setReviewsError(null);
    const res = await fetchAdminReviews({
      status: reviewStatus,
      q: reviewQuery,
    });
    setIsLoadingReviews(false);
    if (res.ok) {
      setReviews(res.data.items || []);
    } else {
      setReviewsError(res.error);
    }
  }, [reviewQuery, reviewStatus]);

  const loadUsers = useCallback(async () => {
    setIsLoadingUsers(true);
    setUsersError(null);
    const res = await fetchAdminUsers({
      role: userRoleFilter,
      q: userQuery,
    });
    setIsLoadingUsers(false);
    if (res.ok) {
      setUsers(res.data.items || []);
    } else {
      setUsersError(res.error);
    }
  }, [userQuery, userRoleFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (section === 'reviews') {
        void loadReviews();
      } else {
        void loadUsers();
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [section, loadReviews, loadUsers]);

  // Escape key on Web closes dropdown / modals cleanly
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const win = globalThis as unknown as {
      addEventListener?: (ev: string, fn: (e: { key?: string }) => void) => void;
      removeEventListener?: (ev: string, fn: (e: { key?: string }) => void) => void;
    };
    const onKeyDown = (e: { key?: string }) => {
      if (e.key === 'Escape') {
        setFilterDropdownOpen(false);
        setPendingDeleteReview(null);
        setPendingRoleChange(null);
      }
    };
    win.addEventListener?.('keydown', onKeyDown);
    return () => win.removeEventListener?.('keydown', onKeyDown);
  }, []);

  const handleUpdateReview = async (
    item: AdminReviewItem,
    payload: {
      verification_status?: 'verified' | 'pending' | 'flagged';
      is_hidden?: boolean;
    },
    successText: string
  ) => {
    setBusyReviewId(item.id);
    const res = await updateAdminReview(item.id, payload);
    setBusyReviewId(null);
    if (res.ok) {
      setReviews((prev) => prev.map((r) => (r.id === item.id ? res.data : r)));
      onNotify(successText);
    } else {
      onNotify(res.error || 'Không thể cập nhật đánh giá.');
    }
  };

  const handleConfirmDeleteReview = async () => {
    if (!pendingDeleteReview) return;
    const target = pendingDeleteReview;
    setBusyReviewId(target.id);
    const res = await deleteAdminReview(target.id);
    setBusyReviewId(null);
    setPendingDeleteReview(null);
    if (res.ok) {
      setReviews((prev) => prev.filter((r) => r.id !== target.id));
      onNotify(`Đã xóa bài đánh giá của ${target.author_name}.`);
    } else {
      onNotify(res.error || 'Không thể xóa đánh giá.');
    }
  };

  const handleConfirmRoleChange = async () => {
    if (!pendingRoleChange) return;
    const { user, nextRole } = pendingRoleChange;
    setBusyUserId(user.id);
    const res = await updateAdminUserRole(user.id, nextRole);
    setBusyUserId(null);
    setPendingRoleChange(null);
    if (res.ok) {
      setUsers((prev) => prev.map((u) => (u.id === user.id ? res.data : u)));
      onNotify(
        `Đã đổi vai trò của ${user.display_name} thành ${getRoleLabel(nextRole)}.`
      );
    } else {
      onNotify(res.error || 'Không thể cập nhật vai trò.');
    }
  };

  const activeFilterLabel =
    section === 'reviews'
      ? REVIEW_STATUS_OPTIONS.find((o) => o.id === reviewStatus)?.label ||
        'Tất cả đánh giá'
      : USER_ROLE_OPTIONS.find((o) => o.id === userRoleFilter)?.label ||
        'Tất cả vai trò';

  return (
    <View style={styles.root}>
      {filterDropdownOpen && (
        <Pressable
          style={styles.backdrop}
          onPress={() => setFilterDropdownOpen(false)}
        />
      )}

      {/* Top Sticky Sub-Navigation & Filter Bar */}
      <View style={styles.topControlsOuter}>
        <View style={styles.topControlsInner}>
          {/* Segmented Switcher */}
          <View style={styles.segmentBar}>
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                setFilterDropdownOpen(false);
                setSection('reviews');
              }}
              style={[
                styles.segmentBtn,
                section === 'reviews' && styles.segmentBtnActive,
              ]}
            >
              <MessageSquare
                size={15}
                color={
                  section === 'reviews'
                    ? COLORS.accentDeep
                    : COLORS.inkSecondary
                }
              />
              <Text
                style={[
                  styles.segmentText,
                  section === 'reviews' && styles.segmentTextActive,
                ]}
              >
                Kiểm duyệt Đánh giá
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => {
                setFilterDropdownOpen(false);
                setSection('users');
              }}
              style={[
                styles.segmentBtn,
                section === 'users' && styles.segmentBtnActive,
              ]}
            >
              <Users
                size={15}
                color={
                  section === 'users' ? COLORS.accentDeep : COLORS.inkSecondary
                }
              />
              <Text
                style={[
                  styles.segmentText,
                  section === 'users' && styles.segmentTextActive,
                ]}
              >
                Quản lý Tài khoản
              </Text>
            </TouchableOpacity>
          </View>

          {/* Search + Dropdown Filter Row */}
          <View style={styles.filterRow}>
            <View style={styles.searchBox}>
              <Search size={15} color={COLORS.inkMuted} />
              <TextInput
                value={section === 'reviews' ? reviewQuery : userQuery}
                onChangeText={
                  section === 'reviews' ? setReviewQuery : setUserQuery
                }
                placeholder={
                  section === 'reviews'
                    ? 'Tìm di tích, người đánh giá, nội dung…'
                    : 'Tìm theo tên hiển thị hoặc email…'
                }
                placeholderTextColor={COLORS.inkMuted}
                style={styles.searchInput}
              />
              {(section === 'reviews' ? reviewQuery : userQuery).length > 0 && (
                <TouchableOpacity
                  onPress={() =>
                    section === 'reviews' ? setReviewQuery('') : setUserQuery('')
                  }
                  hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
                >
                  <X size={14} color={COLORS.inkMuted} />
                </TouchableOpacity>
              )}
            </View>

            <TouchableOpacity
              activeOpacity={0.82}
              onPress={() => setFilterDropdownOpen((v) => !v)}
              style={[
                styles.dropdownTrigger,
                filterDropdownOpen && styles.dropdownTriggerOpen,
              ]}
            >
              <Text style={styles.dropdownTriggerText} numberOfLines={1}>
                {activeFilterLabel}
              </Text>
              {filterDropdownOpen ? (
                <ChevronUp size={15} color={COLORS.accentDeep} />
              ) : (
                <ChevronDown size={15} color={COLORS.inkSecondary} />
              )}
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.82}
              onPress={() =>
                section === 'reviews' ? void loadReviews() : void loadUsers()
              }
              style={styles.refreshIconBtn}
              accessibilityLabel="Tải lại"
            >
              <RefreshCw size={15} color={COLORS.accentDeep} />
            </TouchableOpacity>
          </View>

          {filterDropdownOpen && (
            <View style={styles.dropdownMenu}>
              {section === 'reviews'
                ? REVIEW_STATUS_OPTIONS.map((opt, idx) => {
                    const active = reviewStatus === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        activeOpacity={0.8}
                        onPress={() => {
                          setReviewStatus(opt.id);
                          setFilterDropdownOpen(false);
                        }}
                        style={[
                          styles.dropdownItem,
                          idx > 0 && styles.dropdownItemBorder,
                          active && styles.dropdownItemActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.dropdownItemText,
                            active && styles.dropdownItemTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {active && (
                          <Check size={14} color={COLORS.accentDeep} />
                        )}
                      </TouchableOpacity>
                    );
                  })
                : USER_ROLE_OPTIONS.map((opt, idx) => {
                    const active = userRoleFilter === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        activeOpacity={0.8}
                        onPress={() => {
                          setUserRoleFilter(opt.id);
                          setFilterDropdownOpen(false);
                        }}
                        style={[
                          styles.dropdownItem,
                          idx > 0 && styles.dropdownItemBorder,
                          active && styles.dropdownItemActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.dropdownItemText,
                            active && styles.dropdownItemTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                        {active && (
                          <Check size={14} color={COLORS.accentDeep} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
            </View>
          )}
        </View>
      </View>

      {/* Main List Body */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollOuter}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.scrollInner}>
          {section === 'reviews' ? (
            <>
              {isLoadingReviews && reviews.length === 0 ? (
                <View style={styles.centerBox}>
                  <ActivityIndicator size="small" color={COLORS.accent} />
                  <Text style={styles.centerText}>
                    Đang tải danh sách đánh giá…
                  </Text>
                </View>
              ) : reviewsError ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>
                    Không thể tải dữ liệu kiểm duyệt
                  </Text>
                  <Text style={styles.emptySub}>{reviewsError}</Text>
                </View>
              ) : reviews.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>
                    Không có bài đánh giá nào phù hợp
                  </Text>
                  <Text style={styles.emptySub}>
                    Thử đổi bộ lọc trạng thái hoặc từ khóa tìm kiếm.
                  </Text>
                </View>
              ) : (
                reviews.map((item) => {
                  const statusMeta = getReviewStatusMeta(item);
                  const isBusy = busyReviewId === item.id;
                  return (
                    <View key={item.id} style={styles.card}>
                      <View style={styles.cardTopRow}>
                        <View style={styles.cardTitleCol}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {item.site_name}
                          </Text>
                          <Text style={styles.cardMeta} numberOfLines={1}>
                            {item.author_name}
                            {item.author_email ? ` · ${item.author_email}` : ''}
                            {item.visited_at
                              ? ` · ${formatDateVi(item.visited_at)}`
                              : ''}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusPill,
                            { backgroundColor: statusMeta.bg },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              { color: statusMeta.color },
                            ]}
                          >
                            {statusMeta.label}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.scoreRow}>
                        <Star
                          size={13}
                          color={COLORS.amberStar}
                          fill={COLORS.amberStar}
                        />
                        <Text style={styles.starNum}>{item.rating}/5</Text>
                        <Text style={styles.metaDot}>·</Text>
                        <Text style={styles.scoreMeta}>
                          Điểm xác thực GPS: {Math.round(item.verification_score)}
                          /100
                        </Text>
                      </View>

                      {Boolean(item.comment) && (
                        <Text style={styles.commentText}>{item.comment}</Text>
                      )}

                      {item.photos.length > 0 && (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={styles.photoRow}
                        >
                          {item.photos.map((p) => (
                            <Image
                              key={p.id}
                              source={{
                                uri: resolveBackendAssetUrl(p.public_url),
                              }}
                              style={styles.reviewPhoto}
                            />
                          ))}
                        </ScrollView>
                      )}

                      <View style={styles.actionRow}>
                        <TouchableOpacity
                          activeOpacity={0.82}
                          disabled={isBusy}
                          onPress={() =>
                            handleUpdateReview(
                              item,
                              { verification_status: 'verified', is_hidden: false },
                              'Đã duyệt và hiển thị bài đánh giá.'
                            )
                          }
                          style={[styles.actionBtn, styles.actionBtnApprove]}
                        >
                          <CheckCircle2 size={14} color={COLORS.accentDeep} />
                          <Text style={styles.actionBtnApproveText}>Duyệt</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          activeOpacity={0.82}
                          disabled={isBusy}
                          onPress={() =>
                            handleUpdateReview(
                              item,
                              { verification_status: 'flagged' },
                              'Đã gắn cờ bài đánh giá.'
                            )
                          }
                          style={styles.actionBtn}
                        >
                          <Flag size={14} color={COLORS.amber} />
                          <Text style={styles.actionBtnText}>Gắn cờ</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          activeOpacity={0.82}
                          disabled={isBusy}
                          onPress={() =>
                            handleUpdateReview(
                              item,
                              { is_hidden: !item.is_hidden },
                              item.is_hidden
                                ? 'Đã hiện lại bài đánh giá.'
                                : 'Đã ẩn bài đánh giá khỏi trang công khai.'
                            )
                          }
                          style={styles.actionBtn}
                        >
                          {item.is_hidden ? (
                            <Eye size={14} color={COLORS.inkSecondary} />
                          ) : (
                            <EyeOff size={14} color={COLORS.inkSecondary} />
                          )}
                          <Text style={styles.actionBtnText}>
                            {item.is_hidden ? 'Hiện lại' : 'Ẩn'}
                          </Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          activeOpacity={0.82}
                          disabled={isBusy}
                          onPress={() => setPendingDeleteReview(item)}
                          style={[styles.actionBtn, styles.actionBtnDanger]}
                        >
                          <Trash2 size={14} color={COLORS.danger} />
                          <Text style={styles.actionBtnDangerText}>Xóa</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })
              )}
            </>
          ) : (
            <>
              {isLoadingUsers && users.length === 0 ? (
                <View style={styles.centerBox}>
                  <ActivityIndicator size="small" color={COLORS.accent} />
                  <Text style={styles.centerText}>
                    Đang tải danh sách tài khoản…
                  </Text>
                </View>
              ) : usersError ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>
                    Không thể tải danh sách tài khoản
                  </Text>
                  <Text style={styles.emptySub}>{usersError}</Text>
                </View>
              ) : users.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyTitle}>
                    Không tìm thấy tài khoản nào
                  </Text>
                </View>
              ) : (
                users.map((u) => {
                  const isSelf = Boolean(currentUserId && u.id === currentUserId);
                  const isBusy = busyUserId === u.id;
                  return (
                    <View key={u.id} style={styles.card}>
                      <View style={styles.cardTopRow}>
                        <View style={styles.cardTitleCol}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {u.display_name}
                            {isSelf ? ' (Bạn)' : ''}
                          </Text>
                          <Text style={styles.cardMeta} numberOfLines={1}>
                            {u.email || 'Chưa có email'} · {u.journeys_count}{' '}
                            chuyến đi · Tham gia {formatDateVi(u.created_at)}
                          </Text>
                        </View>
                        <View
                          style={[
                            styles.statusPill,
                            u.role === 'admin'
                              ? { backgroundColor: COLORS.accentSoft }
                              : u.role === 'editor'
                                ? { backgroundColor: COLORS.amberBg }
                                : { backgroundColor: COLORS.surfaceMuted },
                          ]}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              u.role === 'admin'
                                ? { color: COLORS.accentDeep }
                                : u.role === 'editor'
                                  ? { color: COLORS.amber }
                                  : { color: COLORS.inkSecondary },
                            ]}
                          >
                            {getRoleLabel(u.role)}
                          </Text>
                        </View>
                      </View>

                      <View style={styles.roleButtonsRow}>
                        {ROLE_CHOICES.map((choice) => {
                          const selected = u.role === choice.id;
                          return (
                            <TouchableOpacity
                              key={choice.id}
                              activeOpacity={0.82}
                              disabled={selected || isBusy}
                              onPress={() =>
                                setPendingRoleChange({
                                  user: u,
                                  nextRole: choice.id,
                                })
                              }
                              style={[
                                styles.roleChoiceBtn,
                                selected && styles.roleChoiceBtnActive,
                              ]}
                            >
                              {selected && (
                                <Check size={13} color={COLORS.accentDeep} />
                              )}
                              <Text
                                style={[
                                  styles.roleChoiceText,
                                  selected && styles.roleChoiceTextActive,
                                ]}
                              >
                                {choice.label}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  );
                })
              )}
            </>
          )}
        </View>
      </ScrollView>

      {/* Confirm Delete Review Modal */}
      <Modal
        visible={Boolean(pendingDeleteReview)}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingDeleteReview(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconDanger}>
              <Trash2 size={20} color={COLORS.danger} />
            </View>
            <Text style={styles.confirmTitle}>Xóa bài đánh giá này?</Text>
            <Text style={styles.confirmDesc}>
              Bài đánh giá của &ldquo;{pendingDeleteReview?.author_name}&rdquo; tại{' '}
              &ldquo;{pendingDeleteReview?.site_name}&rdquo; sẽ bị xóa vĩnh viễn
              và điểm sao của di tích sẽ tự động tính lại.
            </Text>
            <View style={styles.confirmActions}>
              <TouchableOpacity
                onPress={() => setPendingDeleteReview(null)}
                style={styles.confirmCancelBtn}
              >
                <Text style={styles.confirmCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmDeleteReview}
                style={styles.confirmDangerBtn}
              >
                <Text style={styles.confirmDangerText}>Xóa đánh giá</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Confirm Role Change Modal */}
      <Modal
        visible={Boolean(pendingRoleChange)}
        transparent
        animationType="fade"
        onRequestClose={() => setPendingRoleChange(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.confirmCard}>
            <View style={styles.confirmIconPrimary}>
              <ShieldCheck size={20} color={COLORS.accentDeep} />
            </View>
            <Text style={styles.confirmTitle}>Xác nhận đổi vai trò?</Text>
            <Text style={styles.confirmDesc}>
              Đổi quyền của &ldquo;{pendingRoleChange?.user.display_name}&rdquo;
              từ {getRoleLabel(pendingRoleChange?.user.role || 'user')} sang{' '}
              {getRoleLabel(pendingRoleChange?.nextRole || 'user')}?
            </Text>
            <View style={styles.confirmActions}>
              <TouchableOpacity
                onPress={() => setPendingRoleChange(null)}
                style={styles.confirmCancelBtn}
              >
                <Text style={styles.confirmCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleConfirmRoleChange}
                style={styles.confirmPrimaryBtn}
              >
                <Text style={styles.confirmPrimaryText}>Cập nhật quyền</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: COLORS.bg,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 15,
  },
  topControlsOuter: {
    backgroundColor: COLORS.surface,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
    paddingHorizontal: SPACING.lg,
    paddingVertical: 12,
    zIndex: 20,
    alignItems: 'center',
  },
  topControlsInner: {
    width: '100%',
    maxWidth: 1040,
    gap: 10,
  },
  segmentBar: {
    flexDirection: 'row',
    backgroundColor: COLORS.surfaceMuted,
    borderRadius: RADII.pill,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    height: 40,
    borderRadius: RADII.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  segmentBtnActive: {
    backgroundColor: COLORS.surface,
    ...SHADOWS.card,
  },
  segmentText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.inkSecondary,
  },
  segmentTextActive: {
    color: COLORS.accentDeep,
  },
  filterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchBox: {
    flex: 1,
    height: 40,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    color: COLORS.ink,
    paddingVertical: 0,
  },
  dropdownTrigger: {
    height: 40,
    minWidth: 145,
    maxWidth: 195,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.surface,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  dropdownTriggerOpen: {
    borderColor: COLORS.accent,
    backgroundColor: COLORS.accentSoft,
  },
  dropdownTriggerText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.ink,
    flex: 1,
  },
  refreshIconBtn: {
    width: 40,
    height: 40,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    borderWidth: 1,
    borderColor: COLORS.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdownMenu: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    overflow: 'hidden',
    ...SHADOWS.floating,
  },
  dropdownItem: {
    paddingHorizontal: 14,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dropdownItemBorder: {
    borderTopWidth: 1,
    borderTopColor: COLORS.surfaceMuted,
  },
  dropdownItemActive: {
    backgroundColor: COLORS.accentSoft,
  },
  dropdownItemText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.ink,
  },
  dropdownItemTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  scroll: {
    flex: 1,
  },
  scrollOuter: {
    padding: SPACING.lg,
    paddingBottom: SPACING.xxl + 12,
    alignItems: 'center',
  },
  scrollInner: {
    width: '100%',
    maxWidth: 1040,
    gap: 12,
  },
  centerBox: {
    paddingVertical: 40,
    alignItems: 'center',
    gap: 8,
  },
  centerText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    color: COLORS.inkMuted,
  },
  emptyCard: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 24,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 15,
    fontWeight: '700',
    color: COLORS.ink,
  },
  emptySub: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    color: COLORS.inkSecondary,
    textAlign: 'center',
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
    gap: 10,
    ...SHADOWS.card,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardTitleCol: {
    flex: 1,
    gap: 2,
  },
  cardTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 14.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  cardMeta: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    color: COLORS.inkMuted,
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADII.pill,
  },
  statusPillText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 11.5,
    fontWeight: '700',
  },
  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  starNum: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.ink,
  },
  metaDot: {
    color: COLORS.inkMuted,
  },
  scoreMeta: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12,
    color: COLORS.inkSecondary,
  },
  commentText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13.5,
    lineHeight: 20,
    color: COLORS.ink,
  },
  photoRow: {
    gap: 8,
  },
  reviewPhoto: {
    width: 72,
    height: 72,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.surfaceMuted,
  },
  actionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 4,
  },
  actionBtn: {
    height: 36,
    paddingHorizontal: 12,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  actionBtnApprove: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accentBorder,
  },
  actionBtnApproveText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.accentDeep,
  },
  actionBtnText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  actionBtnDanger: {
    backgroundColor: COLORS.dangerBg,
    borderColor: COLORS.dangerBorder,
  },
  actionBtnDangerText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '700',
    color: COLORS.danger,
  },
  roleButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 2,
  },
  roleChoiceBtn: {
    height: 36,
    paddingHorizontal: 13,
    borderRadius: RADII.pill,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  roleChoiceBtnActive: {
    backgroundColor: COLORS.accentSoft,
    borderColor: COLORS.accentBorder,
  },
  roleChoiceText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 12.5,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  roleChoiceTextActive: {
    color: COLORS.accentDeep,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: COLORS.overlayScrim,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  confirmCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    padding: 20,
    alignItems: 'center',
    gap: 10,
    ...SHADOWS.floating,
  },
  confirmIconDanger: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.dangerBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmIconPrimary: {
    width: 44,
    height: 44,
    borderRadius: RADII.pill,
    backgroundColor: COLORS.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmTitle: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 16.5,
    fontWeight: '700',
    color: COLORS.ink,
    textAlign: 'center',
  },
  confirmDesc: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    lineHeight: 19,
    color: COLORS.inkSecondary,
    textAlign: 'center',
  },
  confirmActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
    marginTop: 6,
  },
  confirmCancelBtn: {
    flex: 1,
    height: 42,
    borderRadius: RADII.md,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmCancelText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.inkSecondary,
  },
  confirmDangerBtn: {
    flex: 1,
    height: 42,
    borderRadius: RADII.md,
    backgroundColor: COLORS.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmDangerText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onDark,
  },
  confirmPrimaryBtn: {
    flex: 1,
    height: 42,
    borderRadius: RADII.md,
    backgroundColor: COLORS.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmPrimaryText: {
    fontFamily: ADMIN_SANS_FONT,
    fontSize: 13,
    fontWeight: '700',
    color: COLORS.onAccent,
  },
});

export default AdminModerationTab;
