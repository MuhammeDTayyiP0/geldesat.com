import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Heart, ImageOff, Images, MapPin, Scale, Store } from 'lucide-react-native';
import type { Listing } from '@/api/types';
import { toggleCompare, useCompareList } from '@/lib/compare';
import { mediaUrl } from '@/lib/config';
import { useFlag } from '@/lib/flags';
import { listingHighlights, isListingFeatured, formatPrice, timeAgo } from '@/lib/format';
import { Badge, Text, radius, space, toast, useTheme } from '@/ui';

type CardListing = Pick<
  Listing,
  'id' | 'title' | 'price' | 'currency' | 'images' | 'city' | 'district' | 'created_at' | 'attrs'
> &
  Partial<
    Pick<
      Listing,
      | 'boosts'
      | 'category_name'
      | 'featured_until'
      | 'user_id'
      | 'store_name'
      | 'status'
      | 'expires_at'
      | 'previous_price'
      | 'distance_km'
    >
  >;

type Props = {
  listing: CardListing;
  /** Stable callbacks (they get the listing back), so the memoized card skips re-renders. */
  onPress: (listing: CardListing) => void;
  favorite?: boolean;
  onFavorite?: (listing: CardListing) => void;
  layout?: 'grid' | 'row' | 'rail';
  statusLabel?: string | null;
};

export const ListingCard = memo(function ListingCard({
  listing,
  onPress,
  favorite,
  onFavorite,
  layout = 'grid',
  statusLabel,
}: Props) {
  const { c } = useTheme();
  const compareOn = useFlag('ilan_karsilastirma');
  const compareList = useCompareList();
  const inCompare = compareOn && compareList.some((x) => x.id === listing.id);
  const cover = mediaUrl(listing.images[0], layout === 'row' ? 240 : 480);
  const urgent = listing.boosts?.includes('ACIL');
  const featured = isListingFeatured(listing);
  const bold = listing.boosts?.includes('KALIN');
  const place = [listing.district, listing.city].filter(Boolean).join(', ');
  const extra = listingHighlights(listing.attrs);
  const prevPrice = listing.previous_price && listing.previous_price > listing.price ? listing.previous_price : null;
  const dropPct = prevPrice ? Math.round(((prevPrice - listing.price) / prevPrice) * 100) : 0;

  const onCompare = () => {
    void toggleCompare({
      id: listing.id,
      title: listing.title,
      price: listing.price,
      currency: listing.currency,
      image: listing.images[0] ?? null,
    }).then((res) => {
      if (res.full) toast.error('En fazla 4 ilanı karşılaştırabilirsiniz');
      else toast.success(res.added ? 'Karşılaştırmaya eklendi' : 'Karşılaştırmadan çıkarıldı');
    });
  };

  const image = (
    <View style={[layout === 'row' ? styles.rowImage : styles.image, { backgroundColor: c.elevated }]}>
      {cover ? (
        <Image source={cover} style={StyleSheet.absoluteFill} contentFit="cover" transition={180} recyclingKey={listing.id} />
      ) : (
        <View style={styles.noImage}>
          <ImageOff size={22} color={c.subtle} />
        </View>
      )}
      {urgent || featured ? (
        <View style={styles.badges}>
          {!statusLabel && urgent ? <Badge label="ACİL" tone="urgent" /> : null}
          {!statusLabel && !urgent && featured && layout !== 'row' ? <Badge label="VİTRİN" tone="primary" /> : null}
        </View>
      ) : null}
      {statusLabel ? (
        <View style={styles.statusBadge}>
          <Badge label={statusLabel} tone="warn" />
        </View>
      ) : null}
      {!statusLabel && listing.images.length > 1 ? (
        <View style={[styles.photoCount, { backgroundColor: c.photoOverlay }]}>
          <Images size={11} color="#ffffff" />
          <Text variant="small" style={[styles.photoCountText, { color: c.photoText }]}>
            1/{listing.images.length}
          </Text>
        </View>
      ) : null}
    </View>
  );

  // A sibling of the card's pressable, not inside it: screen readers reach both.
  const heart = onFavorite ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={favorite ? `${listing.title}: favorilerden çıkar` : `${listing.title}: favorilere ekle`}
      accessibilityState={{ selected: !!favorite }}
      hitSlop={5}
      onPress={() => onFavorite(listing)}
      style={[styles.heart, { backgroundColor: c.surface }]}
    >
      <Heart size={19} color={favorite ? c.danger : c.brand} fill={favorite ? c.danger : 'transparent'} strokeWidth={2.2} />
    </Pressable>
  ) : null;

  const compareBtn =
    compareOn && !statusLabel ? (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={inCompare ? `${listing.title}: karşılaştırmadan çıkar` : `${listing.title}: karşılaştır`}
        accessibilityState={{ selected: inCompare }}
        hitSlop={4}
        onPress={onCompare}
        style={[styles.compareBtn, { backgroundColor: inCompare ? c.primarySolid : c.photoOverlay }]}
      >
        <Scale size={16} color={c.photoText} />
      </Pressable>
    ) : null;

  const body = (
    <View style={layout === 'row' ? styles.rowBody : styles.body}>
      <View style={styles.priceRow}>
        <Text
          variant="bodyStrong"
          style={[styles.price, { color: c.primary }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.76}
        >
          {formatPrice(listing.price, listing.currency)}
        </Text>
        {prevPrice ? (
          <>
            <Text variant="small" tone="muted" style={styles.oldPrice} numberOfLines={1}>
              {formatPrice(prevPrice, listing.currency)}
            </Text>
            {dropPct >= 1 ? (
              <View style={[styles.dropPill, { backgroundColor: c.okSoft }]}>
                <Text variant="small" style={[styles.dropText, { color: c.ok }]}>
                  -%{dropPct}
                </Text>
              </View>
            ) : null}
          </>
        ) : null}
      </View>
      <Text variant="caption" numberOfLines={2} style={[styles.title, bold && styles.bold]}>
        {listing.title}
      </Text>
      {extra.length ? (
        <Text variant="small" tone="muted" numberOfLines={2}>
          {extra.join(' · ')}
        </Text>
      ) : null}
      {listing.store_name ? (
        <View style={styles.storeRow}>
          <Store size={11} color={c.primary} />
          <Text variant="small" tone="primary" numberOfLines={1} style={styles.flex}>
            {listing.store_name}
          </Text>
        </View>
      ) : null}
      <View style={styles.meta}>
        {place ? <MapPin size={11} color={c.subtle} /> : null}
        <Text variant="small" tone="subtle" numberOfLines={1} style={styles.flex}>
          {place || listing.category_name || ''}
        </Text>
      </View>
      {listing.distance_km != null || layout !== 'rail' ? (
        <View style={styles.foot}>
          {listing.distance_km != null ? (
            <Text variant="small" tone="muted" style={styles.distText}>
              {listing.distance_km < 1 ? '<1' : listing.distance_km} km
            </Text>
          ) : null}
          {layout !== 'rail' ? (
            <Text variant="small" tone="subtle">
              {timeAgo(listing.created_at)}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <View
      style={[
        layout === 'row' ? styles.row : styles.card,
        layout === 'rail' && styles.rail,
        { backgroundColor: c.surface, borderColor: c.border },
        urgent && layout === 'row' && { borderColor: c.urgent },
        statusLabel && styles.inactiveCard,
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${listing.title}, ${formatPrice(listing.price, listing.currency)}`}
        onPress={() => onPress(listing)}
        style={({ pressed }) => [layout === 'row' ? styles.rowInner : styles.flexCol, { opacity: pressed ? 0.85 : 1 }]}
      >
        {image}
        {body}
      </Pressable>
      <View pointerEvents="box-none" style={[styles.controls, layout === 'row' ? styles.rowControls : styles.image]}>
        {compareBtn}
        {heart}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { flex: 1, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  rail: { width: 176, flex: 0 },
  image: { width: '100%', aspectRatio: 4 / 3 },
  noImage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  badges: { position: 'absolute', left: space.sm, top: space.sm, flexDirection: 'row', gap: space.xs },
  statusBadge: { position: 'absolute', left: space.sm, right: space.sm, bottom: space.sm },
  photoCount: {
    position: 'absolute',
    right: space.sm,
    bottom: space.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  photoCountText: { fontSize: 11, lineHeight: 13, fontWeight: '600' },
  inactiveCard: { opacity: 0.72 },
  storeRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1 },
  heart: {
    position: 'absolute',
    right: space.xs,
    top: space.xs,
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  controls: { position: 'absolute', top: 0, left: 0 },
  rowControls: { width: 128, bottom: 0 },
  compareBtn: {
    position: 'absolute',
    left: space.xs,
    bottom: space.xs,
    width: 36,
    height: 36,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: 5 },
  oldPrice: { textDecorationLine: 'line-through', fontSize: 11 },
  dropPill: { paddingHorizontal: 5, paddingVertical: 1, borderRadius: radius.sm },
  dropText: { fontSize: 10, fontWeight: '700' },
  distText: { fontSize: 11, fontWeight: '600' },
  flexCol: { flex: 1 },
  rowInner: { flex: 1, flexDirection: 'row' },
  body: { padding: space.sm + 2, gap: 3 },
  price: { fontSize: 18, lineHeight: 24, maxWidth: '100%', fontWeight: '700', fontVariant: ['tabular-nums'] },
  title: { minHeight: 38, fontSize: 14, lineHeight: 19, fontWeight: '500' },
  bold: { fontWeight: '700' },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.xs },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  row: {
    flexDirection: 'row',
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    minHeight: 110,
  },
  rowImage: { width: 128, alignSelf: 'stretch' },
  rowBody: { flex: 1, padding: space.md, gap: 3 },
});
