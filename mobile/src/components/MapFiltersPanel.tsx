import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SlidersHorizontal, X } from 'lucide-react-native';
import { Text } from './Typography';
import { COLORS, SHADOWS } from '../theme';
import { initialFilters, type MapFilters } from '../utils/mapSearch';
import { TRAVEL_MODE_OPTIONS, type HeritageCategory } from '../types/heritage';
import { formatDistance } from '../utils/geoUtils';
import type { Preference } from '../services/trip';

export interface FilterProps {
  filters: MapFilters;
  preference: Preference;
  apply: (f: MapFilters, p: Preference) => void;
  count: (f: MapFilters) => number;
  categories: Record<HeritageCategory, string>;
  wide: boolean;
}

function Chip({ label, active, press }: { label: string; active?: boolean; press: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: !!active }}
    onPress={press} style={[styles.chip, active && styles.active]}>
    <Text style={[styles.label, active && { color: COLORS.onAccent }]}>{label}</Text>
  </Pressable>;
}

export function MapFiltersPanel({
  filters, preference, apply, count, categories, wide, children,
}: React.PropsWithChildren<FilterProps>) {
  const [open, show] = useState(false);
  const [draft, set] = useState(filters);
  const [mode, choose] = useState(preference);
  const chips: [string, Partial<MapFilters>][] = [];
  for (const c of filters.categories) chips.push([categories[c], { categories: filters.categories.filter(v => v !== c) }]);
  if (filters.area) chips.push(['Khu vực này', { area: undefined }]);
  if (filters.radius) chips.push([formatDistance(filters.radius), { radius: 0, area: undefined }]);
  if (filters.foodOnly) chips.push(['Chỉ ẩm thực', { foodOnly: false, food: false }]);
  if (filters.food && !filters.foodOnly) chips.push(['Kèm quán ăn', { food: false }]);
  if (filters.rating) chips.push([filters.rating.toFixed(1) + '+', { rating: 0 }]);
  if (filters.audio) chips.push(['Có thuyết minh', { audio: false }]);
  if (filters.unvisited) chips.push(['Chưa đi', { unvisited: false }]);
  if (filters.open) chips.push(['Đang mở', { open: false }]);
  if (filters.sort) chips.push([filters.sort === 'time' ? 'Nhanh nhất' : filters.sort === 'rating' ? 'Điểm cao' : 'Gần nhất', { sort: undefined }]);
  const update = (patch: Partial<MapFilters>) => set({ ...draft, ...patch });
  const heading = (name: string) => <Text style={styles.heading}>{name}</Text>;
  return <>
    <Pressable style={styles.chip} accessibilityRole="button" accessibilityLabel="Bộ lọc bản đồ"
      onPress={() => { set(filters); choose(preference); show(true); }}>
      <SlidersHorizontal size={15} color={COLORS.accentDeep} />
      <Text style={styles.label}>Bộ lọc{chips.length ? ' (' + chips.length + ')' : ''}</Text>
    </Pressable>
    {children}
    {chips.map(([title, patch]) => <Chip key={title} label={title + ' ×'} active press={() => apply({ ...filters, ...patch }, preference)} />)}
    <Modal transparent visible={open} animationType="fade" onRequestClose={() => show(false)}>
      <View style={[styles.backdrop, wide && { alignItems: 'flex-start', justifyContent: 'flex-start', padding: 18 }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => show(false)} accessibilityLabel="Đóng" />
        <View style={[styles.panel, wide && { width: 410 }]}>
          <View style={styles.row}>
            <Text style={styles.title}>Bộ lọc bản đồ</Text>
            <Chip label="Đặt lại" press={() => { set(initialFilters); choose('auto'); }} />
            <Pressable accessibilityLabel="Đóng" hitSlop={10} onPress={() => show(false)}><X size={20} color={COLORS.ink} /></Pressable>
          </View>
          <ScrollView contentContainerStyle={{ paddingBottom: 16 }}>
            {heading('Loại địa điểm')}
            <View style={styles.row}>
              {(Object.keys(categories) as HeritageCategory[]).map(c => {
                const active = draft.categories.includes(c);
                return <Chip key={c} label={categories[c]} active={active} press={() => update({
                  categories: active ? draft.categories.filter(x => x !== c) : [...draft.categories, c],
                  foodOnly: false,
                })} />;
              })}
              <Chip label="Kèm quán ăn" active={draft.food && !draft.foodOnly}
                press={() => update({ food: !(draft.food && !draft.foodOnly), foodOnly: false, audio: false, unvisited: false })} />
              <Chip label="Chỉ ẩm thực" active={draft.foodOnly}
                press={() => update({ foodOnly: !draft.foodOnly, categories: [], food: !draft.foodOnly, audio: false, unvisited: false })} />
            </View>
            {heading(draft.area ? 'Bán kính từ tâm bản đồ' : 'Bán kính từ điểm xuất phát')}
            <View style={styles.row}>{[500, 1000, 1500, 3000, 5000, 10000, 20000].map(r =>
              <Chip key={r} label={formatDistance(r)} active={draft.radius === r}
                press={() => update({ radius: draft.radius === r ? 0 : r })} />)}</View>
            {heading('Phương tiện')}
            <View style={styles.row}>{TRAVEL_MODE_OPTIONS.map(m =>
              <Chip key={m.id} label={m.label} active={mode === m.id}
                press={() => choose(mode === m.id ? 'auto' : m.id)} />)}</View>
            {heading('Đánh giá và trạng thái')}
            <View style={styles.row}>
              {[4, 4.5].map(r => <Chip key={r} label={'Từ ' + r.toFixed(1)} active={draft.rating === r}
                press={() => update({ rating: draft.rating === r ? 0 : r })} />)}
              <Chip label="Đang mở cửa" active={draft.open} press={() => update({ open: !draft.open })} />
              <Chip label="Di tích chưa đi" active={draft.unvisited} press={() => update({ unvisited: !draft.unvisited, foodOnly: false })} />
              <Chip label="Có thuyết minh" active={draft.audio} press={() => update({ audio: !draft.audio, foodOnly: false })} />
            </View>
            {draft.open && <Text style={styles.note}>Chỉ tính nơi có giờ mở cửa hằng ngày rõ ràng, theo giờ Việt Nam.</Text>}
            {heading('Sắp xếp')}
            <View style={styles.row}>{(['distance', 'rating', 'time'] as const).map((sort, i) =>
              <Chip key={sort} label={['Gần nhất', 'Điểm cao', 'Thời gian dự kiến'][i]} active={draft.sort === sort}
                press={() => update({ sort: draft.sort === sort ? undefined : sort })} />)}</View>
          </ScrollView>
          <Chip label={'Xem ' + (open ? count(draft) : 0) + ' địa điểm'} active press={() => { apply(draft, mode); show(false); }} />
        </View>
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: COLORS.overlayScrim, justifyContent: 'flex-end' },
  panel: { maxHeight: '88%', backgroundColor: COLORS.surface, borderRadius: 22, padding: 18, paddingBottom: 32, ...SHADOWS.floating },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  title: { fontSize: 18, flex: 1, color: COLORS.ink, fontWeight: '700' },
  heading: { fontWeight: '600', color: COLORS.ink, marginTop: 16, marginBottom: 8 },
  note: { color: COLORS.inkMuted, fontSize: 12, marginTop: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 20,
    backgroundColor: COLORS.surface, borderColor: COLORS.borderStrong, borderWidth: 1, paddingHorizontal: 12, minHeight: 34 },
  active: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  label: { fontSize: 12, color: COLORS.accentDeep, fontWeight: '600' },
});
