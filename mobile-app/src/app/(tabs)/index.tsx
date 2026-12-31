import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useRouter, useScrollToTop, type Href } from 'expo-router';
import type { FlashListRef } from '@shopify/flash-list';
import type { Listing } from '@/api/types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Bell, ChevronRight, Heart, LocateFixed, MapPin, Search, Sparkles } from 'lucide-react-native';
import { catalog, listings as listingsApi } from '@/api/endpoints';
import { keys, queryClient, useConfig, useCounts, useRoots } from '@/api/queries';
import { useSession } from '@/auth/session';
import { categoryIcon } from '@/features/catalog/categoryIcon';
import { Showcase } from '@/features/listing/Showcase';
import { ListingGrid } from '@/features/listing/ListingGrid';
import { ListingRail } from '@/features/listing/ListingRail';
import { useNearbyCity } from '@/features/location/nearby';
import { OptionPicker } from '@/features/location/OptionPicker';
import { useFlag } from '@/lib/flags';
import { formatNumber, uniqueById } from '@/lib/format';
import { Button, CountDot, EmptyState, ErrorState, IconButton, Skeleton, Text, Wordmark, hairline, radius, space, toast, useTheme } from '@/ui';

const PAGE = 24;

/** Admin → Ayarlar → Mobil ana sayfa bölümleri; the server sends the same default. */
const DEFAULT_SECTIONS = ['hero', 'categories', 'featured', 'recent', 'stats'];

export default function DiscoverScreen() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const session = useSession();
  const discovery = useFlag('kesif_v2');
  const fiyatDusenler = useFlag('fiyat_dususu_vitrini');
  const { data: counts } = useCounts();
  const { data: config } = useConfig();
  const roots = useRoots();
  const nearby = useNearbyCity();
  const [cityPicker, setCityPicker] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Tapping the tab again scrolls back to the top.
  const listRef = useRef<FlashListRef<Listing>>(null);
  useScrollToTop(listRef);

  const stats = useQuery({ queryKey: keys.stats, queryFn: catalog.stats, staleTime: 5 * 60_000 });
  const homeRails = useQuery({ queryKey: keys.homeRails, queryFn: catalog.homeRails, staleTime: 30_000 });
  const near = useQuery({
    queryKey: keys.rail(`city:${nearby.city}`),
    queryFn: () => catalog.listings({ city: nearby.city ?? undefined, limit: 12, skipCount: true }),
    enabled: !!nearby.city,
  });
  const feed = useInfiniteQuery({
    queryKey: keys.rail('latest'),
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      if (!pageParam) {
        const rails = await queryClient.fetchQuery({queryKey:keys.homeRails, queryFn:catalog.homeRails, staleTime:30_000});
        return { listings:rails.latest, total:rails.latestPages*PAGE };
      }
      return catalog.listings({ limit: PAGE, offset: pageParam, sort: 'newest' });
    },
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, p) => n + p.listings.length, 0);
      return last.listings.length === PAGE && loaded < last.total ? loaded : undefined;
    },
  });
  // "Son baktıklarınız" comes from the account, so it is the same on the website and every device.
  const recentQuery = useQuery({
    queryKey: keys.recent,
    queryFn: listingsApi.recent,
    enabled: session.status === 'signedIn',
    select: (rows) => rows.filter((r) => r.live).slice(0, 12),
  });
  const recent = session.status === 'signedIn' ? (recentQuery.data ?? []) : [];
  const latest = useMemo(() => uniqueById(feed.data?.pages.flatMap((p) => p.listings) ?? []), [feed.data]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['rail'] }),
      queryClient.invalidateQueries({ queryKey: keys.stats }),
      queryClient.invalidateQueries({ queryKey: keys.roots }),
      queryClient.invalidateQueries({ queryKey: keys.counts }),
      queryClient.invalidateQueries({ queryKey: keys.recent }),
    ]);
    setRefreshing(false);
  }, []);

  const askLocation = async () => {
    const result = await nearby.locate();
    if (result.error) {
      toast.info(result.error);
      setCityPicker(true);
    }
  };

  const announcement = config?.mobileApp?.announcement;
  const sections = config?.homeSections ?? DEFAULT_SECTIONS;
  const showStats = sections.includes('stats') && !!stats.data;
  const statsLine = stats.data ? `${formatNumber(stats.data.listings)} ilan · ${formatNumber(stats.data.cities)} şehir` : '';
  const showFeed = sections.includes('recent');

  const searchBox = (
    <Pressable
      key="search"
      accessibilityRole="search"
      accessibilityLabel="İlan ara"
      onPress={() => router.push({ pathname: '/ara', params: { focus: '1' } })}
      style={[styles.search, { backgroundColor: c.surface, borderColor: c.border }]}
    >
      <Search size={20} color={c.subtle} />
      <Text tone="subtle" style={styles.flex}>
        Marka, model veya ilan no
      </Text>
    </Pressable>
  );

  // In the admin's order. Search stays even when the welcome block is hidden; the
  // statistics join the welcome block when both are on; "Son eklenenler" is the feed below.
  const blocks: Record<string, React.ReactNode> = {
    hero: (
      <View key="hero" style={styles.heroBlock}>
        <View style={styles.hero}>
          <View style={styles.headRow}>
            <Text variant="title" style={{ flexGrow: 1 }}>Ne arıyorsunuz?</Text>
            {discovery && <Button title={nearby.city || 'Tüm Türkiye'} icon={MapPin} variant="soft" size="sm" onPress={() => setCityPicker(true)} />}
          </View>
          <Text tone="muted">{showStats ? statsLine : 'Türkiye’nin ücretsiz ilan platformu'}</Text>
        </View>
        {searchBox}
      </View>
    ),
    stats:
      showStats && !sections.includes('hero') ? (
        <Text key="stats" tone="muted" style={styles.hero}>
          {statsLine}
        </Text>
      ) : null,
    categories: <CategoryStrip key="categories" loading={roots.isLoading} roots={roots.data?.roots ?? []} counts={roots.data?.counts ?? {}} />,
    featured: (
      <View key="featured" style={styles.heroBlock}>
        <ListingRail
          title="Acil satılık"
          subtitle="Sahibi hızlı satmak istiyor"
          items={homeRails.data?.urgent}
          loading={homeRails.isLoading}
          onSeeAll={() => router.push({ pathname: '/sonuclar', params: { urgent: '1', title: 'Acil satılık' } })}
        />
        {discovery && homeRails.data?.featured.some((l) => l.images.length) ?
          <Showcase items={homeRails.data.featured} /> : <ListingRail
          title="Vitrin"
          items={homeRails.data?.featured}
          loading={homeRails.isLoading}
          onSeeAll={() => router.push({ pathname: '/sonuclar', params: { featured: '1', title: 'Vitrin ilanları' } })}
        />}
      </View>
    ),
  };

  const prioritizeCity = discovery && !!nearby.city && sections.includes('featured');
  const nearbyBlock = (
    <>
      {nearby.city ? (
        near.isError && !near.data ? <ErrorState compact error={near.error} onRetry={() => void near.refetch()} /> :
        !near.isLoading && (near.data?.listings?.length ?? 0) === 0 ? (
          <View style={[styles.nearbyCard, { backgroundColor: c.surface, borderColor: c.border }]}>
            <View style={[styles.nearbyIcon, { backgroundColor: c.elevated }]}>
              <MapPin size={20} color={c.subtle} />
            </View>
            <View style={styles.flex}>
              <Text variant="bodyStrong">{nearby.city} civarında</Text>
              <Text variant="caption" tone="muted">
                {nearby.city} için henüz ilan yok.
              </Text>
            </View>
            <Button title="Şehri değiştir" size="sm" variant="outline" onPress={() => setCityPicker(true)} />
          </View>
        ) : (
          <View>
            <ListingRail
              title={`${nearby.city} civarında`}
              items={near.data?.listings}
              loading={near.isLoading}
              onSeeAll={() => router.push({ pathname: '/sonuclar', params: { city: nearby.city ?? '' } })}
            />
            <Pressable onPress={() => setCityPicker(true)} style={styles.changeCity} hitSlop={6}>
              <MapPin size={13} color={c.subtle} />
              <Text variant="small" tone="subtle">
                Şehri değiştir
              </Text>
            </Pressable>
          </View>
        )
      ) : (
        <View style={[styles.nearbyPromptCard, { backgroundColor: c.surface, borderColor: c.border }]}>
          <View style={styles.nearbyPromptHead}>
            <View style={[styles.nearbyIcon, { backgroundColor: c.primarySoft }]}>
              <LocateFixed size={20} color={c.primary} />
            </View>
            <View style={styles.flex}>
              <Text variant="bodyStrong">Yakınınızdaki ilanlar</Text>
              <Text variant="caption" tone="muted">
                Konumunuzu kullanın veya şehrinizi seçin
              </Text>
            </View>
          </View>
          <View style={styles.nearbyActions}>
            <Button
              title={nearby.locating ? 'Konum alınıyor…' : 'Konumumu kullan'}
              icon={LocateFixed}
              size="sm"
              variant="outline"
              loading={nearby.locating}
              onPress={askLocation}
              style={styles.flex}
            />
            <Button
              title="Şehir seç"
              icon={MapPin}
              size="sm"
              variant="soft"
              onPress={() => setCityPicker(true)}
              style={styles.flex}
            />
          </View>
        </View>
      )}
    </>
  );

  const header = (
    <View style={styles.header}>
      {announcement ? (
        <View style={[styles.announcement, { backgroundColor: c.primarySoft }]}>
          <Sparkles size={16} color={c.primary} />
          <Text variant="caption" tone="primary" style={styles.flex}>
            {announcement}
          </Text>
        </View>
      ) : null}

      {sections.includes('hero') ? null : searchBox}
      {sections.map((name) => name === 'featured' && prioritizeCity ? (
        <View key={name} style={styles.headerGroup}>
          {nearbyBlock}
          {blocks[name]}
        </View>
      ) : blocks[name] ?? null)}
      {homeRails.isError && !homeRails.data && !showFeed ? <ErrorState compact error={homeRails.error} onRetry={() => void homeRails.refetch()} /> : null}

      {fiyatDusenler && homeRails.data?.priceDropped?.length ? (
        <ListingRail
          title="Fiyatı düşenler"
          subtitle="Yakın zamanda indirime giren ilanlar"
          items={homeRails.data.priceDropped}
          onSeeAll={() => router.push({ pathname: '/sonuclar', params: { priceDropped: '1', title: 'Fiyatı düşenler' } })}
        />
      ) : null}

      {prioritizeCity ? null : nearbyBlock}

      {recent.length ? (
        <ListingRail title="Son baktıklarınız" items={recent} onSeeAll={() => router.push('/son-bakilanlar')} />
      ) : null}

      {showFeed ? (
        <Text variant="subheading" style={styles.feedTitle}>
          Yeni ilanlar
        </Text>
      ) : null}
    </View>
  );

  return (
    <View style={[styles.flex, { backgroundColor: c.bg }]}>
      <View style={[styles.topBar, { paddingTop: insets.top, backgroundColor: c.surface, borderBottomColor: c.border }]}>
        <Wordmark />
        <View style={styles.topActions}>
          <IconButton icon={MapPin} label="Haritada ara" onPress={() => router.push('/harita' as Href)} />
          <IconButton icon={Heart} label="Favoriler" onPress={() => router.push('/favoriler')} />
          <IconButton
            icon={Bell}
            label="Bildirimler"
            onPress={() => router.push(session.status === 'signedIn' ? '/bildirimler' : '/giris')}
            badge={<CountDot count={counts?.notifications ?? 0} />}
          />
        </View>
      </View>

      <ListingGrid
        listRef={listRef}
        listings={showFeed ? latest : []}
        loading={showFeed && feed.isLoading}
        header={header}
        refreshing={refreshing}
        onRefresh={onRefresh}
        onEndReached={() => showFeed && feed.hasNextPage && !feed.isFetchingNextPage && feed.fetchNextPage()}
        loadingMore={feed.isFetchingNextPage}
        loadMoreError={showFeed && feed.isFetchNextPageError}
        onRetryMore={() => void feed.fetchNextPage()}
        empty={
          !showFeed ? null : feed.isError && !feed.data ? (
            <ErrorState error={feed.error} onRetry={() => feed.refetch()} compact />
          ) : (
            <EmptyState
              compact
              icon={Sparkles}
              title="Henüz ilan yok"
              message="İlk ilanı siz verin; ilan vermek ücretsiz."
            />
          )
        }
      />

      <OptionPicker
        visible={cityPicker}
        onClose={() => setCityPicker(false)}
        title="Şehrinizi seçin"
        value={nearby.city}
        onSelect={(city) => void nearby.setCity(city)}
        allLabel="Tüm Türkiye"
      />
    </View>
  );
}

function CategoryStrip({
  roots,
  counts,
  loading,
}: {
  roots: { id: string; name: string; slug: string; icon: string | null }[];
  counts: Record<string, number>;
  loading: boolean;
}) {
  const { c, dark } = useTheme();
  const router = useRouter();
  if (loading) {
    return (
      <View style={styles.catRow}>
        {[0, 1, 2, 3].map((i) => (
          <View key={i} style={styles.catItem}>
            <Skeleton width={56} height={56} rounded={18} />
            <Skeleton width={52} height={10} />
          </View>
        ))}
      </View>
    );
  }
  return (
    <View style={styles.catWrap}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.catRow}>
        {roots.map((cat) => {
          const { icon: Icon, tint } = categoryIcon(cat.icon, dark);
          return (
            <Pressable
              key={cat.id}
              accessibilityRole="button"
              accessibilityLabel={`${cat.name} kategorisi`}
              onPress={() => router.push({ pathname: '/kategoriler', params: { root: cat.id } })}
              style={styles.catItem}
            >
              <View style={[styles.catIcon, { backgroundColor: `${tint}1a` }]}>
                <Icon size={26} color={tint} strokeWidth={1.9} />
              </View>
              <Text variant="small" numberOfLines={3} style={styles.catLabel}>
                {cat.name}
              </Text>
              {counts[cat.id] ? (
                <Text variant="small" tone="subtle" style={styles.catCount}>
                  {formatNumber(counts[cat.id])}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
        <Pressable onPress={() => router.push('/kategoriler')} style={styles.catItem} accessibilityRole="button">
          <View style={[styles.catIcon, { backgroundColor: c.elevated }]}>
            <ChevronRight size={24} color={c.muted} />
          </View>
          <Text variant="small" style={styles.catLabel}>
            Tümü
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingBottom: space.sm,
    borderBottomWidth: hairline,
  },
  topActions: { flexDirection: 'row', alignItems: 'center' },
  headerGroup: { gap: space.xl },
  header: { gap: space.xl, paddingTop: space.lg, marginHorizontal: -space.md, paddingBottom: space.sm },
  announcement: {
    marginHorizontal: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
  },
  headRow: {flexDirection:'row', alignItems:'center', gap:space.sm, flexWrap:'wrap'},
  hero: { paddingHorizontal: space.lg, gap: 2 },
  heroBlock: { gap: space.xl },
  search: {
    marginHorizontal: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 50,
    paddingHorizontal: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    marginTop: -space.sm,
  },
  catWrap: { marginTop: -space.xs },
  catRow: { paddingHorizontal: space.lg, gap: space.md, flexDirection: 'row' },
  catItem: { width: 96, alignItems: 'center', gap: 6 },
  catIcon: { width: 60, height: 60, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  catLabel: { textAlign: 'center' },
  catCount: { marginTop: -4 },
  nearbyCard: {
    marginHorizontal: space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: hairline,
  },
  nearbyPromptCard: {
    marginHorizontal: space.lg,
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: hairline,
  },
  nearbyPromptHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  nearbyActions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  nearbyIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  changeCity: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: space.lg, marginTop: space.sm },
  feedTitle: { paddingHorizontal: space.lg },
});
