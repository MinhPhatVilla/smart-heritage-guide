import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { COLORS } from '../theme';
import type { DemoReview, DemoStop } from '../hooks/useDemoReview';

function identity(stop: DemoStop) {
  return stop.site_id || ('meal-' + stop.day + '-' + (stop.restaurant_id || stop.title));
}

function slot(stop?: DemoStop) {
  return stop ? 'N' + (stop.day + (stop.shift || 0)) + ' · ' + stop.arrival + '–' + stop.departure : '—';
}

export function DemoReviewCard({ review, apply }: {
  review: DemoReview;
  apply: (strategy: string) => void;
}) {
  const [choice, setChoice] = useState('recommended');
  const selected = review.options.find(o => o.id === choice) ?? review.options[0];
  const after = selected?.timeline ?? [];
  const removed = review.before.filter(a => !after.some(b => identity(a) === identity(b)));
  const last = review.history[review.history.length - 1];
  const clock = review.variables;
  const drift = clock.delta_t_min;
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>{review.applied ? 'Đã đổi lịch mô phỏng' : 'So sánh lịch mô phỏng'}</Text>
      <Text style={styles.note}>{review.label} · {review.history.length} lần đổi</Text>
      <Text style={styles.text}>
        {clock.planned_anchor} → {clock.current_time_sim} · {drift === 0 ? 'Đúng giờ' : (drift < 0 ? 'Sớm ' : 'Trễ ') + Math.abs(drift) + ' phút'}
      </Text>
      {clock.clock_adjusted && <Text style={styles.note}>Tính từ giờ rời điểm gần nhất đã xác nhận.</Text>}
      {review.triggers.map((trigger, i) => <Text key={i} style={styles.note}>{trigger.title}</Text>)}
      {last && <Text style={styles.note}>Lần gần nhất từ {last.actor === 'phone' ? 'ứng dụng' : 'bảng demo'} · {last.strategy}</Text>}
      {selected && <>
        {review.options.length > 1 && review.options.map(o => (
          <TouchableOpacity key={o.id} onPress={() => setChoice(o.id)}
            accessibilityRole="button" accessibilityState={{selected:o.id===selected.id}}
            style={[styles.option, o.id===selected.id && styles.chosen]}>
            <Text style={styles.text}>{o.label}</Text>
          </TouchableOpacity>
        ))}
        <View style={styles.row}><Text style={styles.time}>Hiện tại</Text><Text style={styles.time}>Đề xuất</Text></View>
        {[...after, ...removed].map((stop, index) => {
          const old = review.before.find(s => identity(s) === identity(stop));
          const next = after[index];
          const tag = !next ? 'Bỏ' : !old ? 'Thêm' : next.completed ? 'Đã đi' : slot(old) !== slot(next) ? 'Đổi giờ' : 'Giữ';
          return <View key={identity(stop) + index} style={styles.item}>
            <Text style={styles.text}>{stop.title} · {tag}</Text>
            <View style={styles.row}>
              <Text style={styles.time}>{slot(old)}</Text>
              <Text style={[styles.time, styles.next]}>{slot(next)}</Text>
            </View>
          </View>;
        })}
        {after.length ? (
          <TouchableOpacity style={styles.apply} onPress={() => apply(selected.id)}>
            <Text style={styles.buttonText}>Đổi sang lịch này</Text>
          </TouchableOpacity>
        ) : <Text style={styles.note}>Không còn điểm phù hợp. Hãy chọn phương án khác.</Text>}
      </>}
      <Text style={styles.note}>Mô phỏng không ghi đè lịch đã lưu hoặc tạo check-in. Chọn “Về thực tế” trên bảng demo để thoát.</Text>
    </View>
  );
}

const styles=StyleSheet.create({
  panel:{padding:14,borderWidth:1,borderColor:COLORS.accentDeep,borderRadius:14,gap:8,backgroundColor:COLORS.surface},
  title:{fontSize:16,fontWeight:'700',color:COLORS.accentDeep},
  note:{fontSize:13,lineHeight:19,color:COLORS.inkSecondary},
  text:{fontSize:14,color:COLORS.ink,fontWeight:'600'},
  row:{flexDirection:'row',gap:8},
  time:{flex:1,fontSize:13,color:COLORS.inkSecondary,fontVariant:['tabular-nums']},
  next:{color:COLORS.accentDeep,fontWeight:'700'},
  item:{paddingVertical:6,gap:4,borderTopWidth:1,borderColor:'#dce7df'},
  option:{padding:9,borderRadius:8,borderWidth:1,borderColor:'#dce7df'},
  chosen:{backgroundColor:'#e5f4ec',borderColor:COLORS.accentDeep},
  apply:{alignItems:'center',padding:12,borderRadius:10,backgroundColor:COLORS.accentDeep},
  buttonText:{fontSize:14,fontWeight:'700',color:COLORS.white},
});
