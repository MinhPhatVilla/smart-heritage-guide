import React, { useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Switch, View } from 'react-native';
import { File } from 'expo-file-system';
import { Text } from './Typography';
import { gemma } from '../services/gemma';
import { COLORS } from '../theme';

const modelPage = 'https://huggingface.co/litert-community/gemma-3-270m-it/tree/main';
const filename = 'gemma3-270m-it-q8.litertlm';

interface Props {
  enabled: boolean;
  installed: boolean;
  busy: boolean;
  onEnable: (value: boolean) => void;
  onInstall: (value: boolean) => void;
}

export function OfflineGuideBar({ enabled, installed, busy, onEnable, onInstall }: Props) {
  const [expanded, setExpanded] = useState(false);
  const [working, setWorking] = useState(false);
  const disabled = busy || working;

  async function importModel() {
    if (!gemma || disabled) return;
    setWorking(true);
    try {
      const file = await File.pickFileAsync({ multipleFiles: false });
      if (file.canceled) return;
      await gemma.install(file.result.uri);
      onInstall(true);
      setExpanded(false);
    } catch {
      Alert.alert('Không thể cài Gemma', 'Kiểm tra dung lượng trống và chọn đúng tệp ' + filename + ' từ trang chính thức. Bạn vẫn có thể tra cứu danh mục.');
    } finally {
      setWorking(false);
    }
  }

  function removeModel() {
    Alert.alert('Gỡ Gemma khỏi DiGo?', 'Dữ liệu địa điểm và tệp tải về vẫn được giữ lại.', [
      { text: 'Hủy', style: 'cancel' },
      { text: 'Gỡ', style: 'destructive', onPress: async () => {
        if (!gemma) return;
        setWorking(true);
        try {
          await gemma.remove();
          onInstall(false);
          setExpanded(false);
        } catch {
          Alert.alert('Chưa gỡ được mô hình. Vui lòng thử lại.');
        } finally {
          setWorking(false);
        }
      } },
    ]);
  }

  return (
    <View style={styles.bar}>
      <View style={styles.row}>
        <Text style={styles.title}>Tra cứu ngoại tuyến</Text>
        {enabled && gemma && (
          <Pressable disabled={disabled} onPress={() => setExpanded(v => !v)} hitSlop={6}
            accessibilityRole="button" accessibilityState={{ expanded }}>
            <Text style={styles.action}>{installed ? 'Gemma 270M' : 'Cài Gemma'}</Text>
          </Pressable>
        )}
        <Switch value={enabled} onValueChange={onEnable} disabled={disabled}
          accessibilityLabel="Tra cứu ngoại tuyến" trackColor={{ true: COLORS.accent }} />
      </View>
      {enabled && (
        <Text style={styles.note}>
          {working ? 'Đang xử lý tệp mô hình…' : installed
            ? 'Gemma 3 270M và danh mục DiGo chạy trên máy.'
            : gemma ? 'Đang dùng danh mục trên máy. Cài Gemma để tóm tắt tư liệu.'
              : 'Đang dùng danh mục trên máy. Gemma cần bản Android riêng của DiGo.'}
        </Text>
      )}
      {enabled && expanded && gemma && !working && (
        installed ? (
          <Pressable disabled={disabled} onPress={removeModel} accessibilityRole="button">
            <Text style={styles.action}>Gỡ mô hình khỏi DiGo</Text>
          </Pressable>
        ) : (
          <>
            <Text style={styles.note}>Tải {filename} (304 MB) từ Hugging Face sau khi xem điều khoản của Google. Chọn đúng tệp gốc để cài.</Text>
            <View style={styles.row}>
              <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(modelPage)
                .catch(() => Alert.alert('Không mở được trình duyệt', modelPage))}>
                <Text style={styles.action}>Mở trang tải</Text>
              </Pressable>
              <Pressable disabled={disabled} onPress={importModel} accessibilityRole="button">
                <Text style={styles.action}>Chọn tệp đã tải</Text>
              </Pressable>
            </View>
          </>
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: 18, paddingBottom: 6, gap: 4, borderBottomWidth: 1, borderColor: COLORS.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, justifyContent: 'space-between' },
  title: { flex: 1, color: COLORS.ink, fontSize: 13, fontWeight: '600' },
  note: { fontSize: 12, lineHeight: 17, color: COLORS.inkSecondary },
  action: { fontSize: 13, color: COLORS.accentDeep, fontWeight: '700', paddingVertical: 9 },
});
