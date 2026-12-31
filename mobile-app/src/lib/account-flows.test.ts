/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearDraft, loadDraft, saveDraft } from './storage';
import { catchUpPages } from './chat-sync';
import { accountPages } from './account-pages';
import { appRouteForWebPath } from './links';

test('switching accounts preserves the draft and original listing retry key', async () => {
  const first = { title: 'Telefon', clientKey: 'attempt_1' };
  await saveDraft(first, 'a');
  assert.equal(await loadDraft('b'), null);
  await saveDraft({ title: 'Bisiklet', clientKey: 'attempt_2' }, 'b');
  await clearDraft('b');
  assert.equal(await loadDraft('b'), null);
  assert.deepEqual((await loadDraft('a'))?.draft, first);
});

test('a legacy draft survives another account signing out', async () => {
  await AsyncStorage.setItem('geldesat.listingDraft.v2', JSON.stringify({ owner: 'old', draft: { title: 'Tablet' } }));
  await clearDraft('other');
  assert.equal(await loadDraft('other'), null);
  assert.deepEqual((await loadDraft('old'))?.draft, { title: 'Tablet' });
  await clearDraft('old');
  assert.equal(await loadDraft('old'), null);
});

test('reconnect applies every page and keeps the first server watermark', async () => {
  const seen: number[] = [];
  const watermark = await catchUpPages(
    async (cursor) => {
      const i = Number(cursor?.id ?? 0);
      return { i, syncFrom: 'start-' + i, cursor: i < 2 ? { at: 'same', id: String(i + 1) } : null };
    },
    (page) => {
      seen.push(page.i);
      return true;
    },
    true,
  );
  assert.deepEqual(seen, [0, 1, 2]);
  assert.equal(watermark, 'start-0');
});

test('stale thread and failed second page never advance the watermark', async () => {
  const page = { syncFrom: 'before', cursor: { at: 'same', id: 'next' } };
  assert.equal(
    await catchUpPages(
      async () => page,
      () => false,
      true,
    ),
    null,
  );
  await assert.rejects(
    catchUpPages(
      async (cursor) => {
        if (cursor) throw new Error('offline');
        return page;
      },
      () => true,
      true,
    ),
    /offline/,
  );
  assert.equal(
    await catchUpPages(
      async () => page,
      () => true,
      false,
    ),
    'before',
  );
});

test('a notification opens the referenced listing', () => {
  assert.deepEqual(appRouteForWebPath('/ilan/telefon-123?from=notification'), { pathname: '/ilan/[id]', params: { id: 'telefon-123' } });
});

test('account pagination keeps pinned conversations unique across refreshes', async () => {
  const pages = await accountPages<{ id: string }>(async (before) =>
    before ? [{ id: 'b' }, { id: 'c' }] : [{ id: 'a' }, { id: 'b', nextPage: 'next' }],
  );
  assert.deepEqual(
    pages.map((p) => p.id),
    ['a', 'b', 'c'],
  );
});
