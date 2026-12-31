import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import type { Listing } from '@/api/types';
import { mediaUrl } from '@/lib/config';
import { formatPrice } from '@/lib/format';
import { IconButton, Text, radius, space, useTheme } from '@/ui';

type Slide = Pick<Listing, 'id' | 'title' | 'images' | 'city' | 'price' | 'currency'>;

export function Showcase({ items, store = false }: { items: Slide[]; store?: boolean }) {
  const { c } = useTheme();
  const router = useRouter();
  const [index, setIndex] = useState(0);
  const photos = items.filter((item) => item.images[0]);
  if (!photos.length) return null;
  const active = index % photos.length;
  const item = photos[active];
  return (
    <View style={[styles.frame, { backgroundColor: c.surface, borderColor: c.border }, !store && styles.inset]}>
      <View style={styles.head}>
        <Text variant="subheading" style={styles.flex}>
          {store ? 'Mağaza vitrini' : 'Vitrin'}
        </Text>
        {!store && (
          <Pressable
            hitSlop={8}
            accessibilityRole="link"
            onPress={() => router.push({ pathname: '/sonuclar', params: { featured: '1', title: 'Vitrin' } })}
          >
            <Text variant="label" tone="primary">
              Tümü
            </Text>
          </Pressable>
        )}
        {photos.length > 1 && (
          <>
            <IconButton
              icon={ChevronLeft}
              label="Önceki ilan"
              size={34}
              onPress={() => setIndex((active + photos.length - 1) % photos.length)}
            />
            <Text variant="small" tone="muted">
              {active + 1} / {photos.length}
            </Text>
            <IconButton
              icon={ChevronRight}
              label="Sonraki ilan"
              size={34}
              onPress={() => setIndex((active + 1) % photos.length)}
            />
          </>
        )}
      </View>
      <Pressable
        accessibilityRole="link"
        onPress={() => router.push({ pathname: '/ilan/[id]', params: { id: item.id } })}
        style={styles.slide}
      >
        <Image
          source={mediaUrl(item.images[0], 800)}
          recyclingKey={item.id}
          contentFit="cover"
          style={StyleSheet.absoluteFill}
        />
        <View style={[styles.caption, { backgroundColor: c.photoOverlay }]}>
          <Text variant="bodyStrong" numberOfLines={2} style={{ color: c.photoText }}>
            {item.title}
          </Text>
          <View style={styles.row}>
            <Text variant="heading" style={{ color: c.photoText }}>
              {formatPrice(item.price, item.currency)}
            </Text>
            <Text variant="caption" style={{ color: c.photoText }}>
              {item.city}
            </Text>
          </View>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.xl },
  inset: { marginHorizontal: space.lg },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingLeft: space.lg,
    paddingRight: space.sm,
    minHeight: 50,
  },
  flex: { flex: 1 },
  slide: { width: '100%', aspectRatio: 1.65, minHeight: 190, maxHeight: 340, justifyContent: 'flex-end' },
  caption: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: space.sm },
});
