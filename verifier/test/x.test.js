import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPost, parsePostId, postTime, unmetTerms } from '../src/x.js';

const terms = { handle: 'nitesh_on_chain', notBefore: 0, postBy: 4e9, link: 'web3.okx.com/xlayer', tag: '@XLayerOfficial', text: '' };
const post = { author: 'nitesh_on_chain', text: 'go build @XLayerOfficial https://web3.okx.com/xlayer/build-x-series', urls: ['https://web3.okx.com/xlayer/build-x-series'], mentions: ['XLayerOfficial'], hashtags: [] };

test('parses ids and post time', () => {
  assert.equal(parsePostId('https://x.com/a/status/2127681003841810652?s=19'), '2127681003841810652');
  assert.equal(postTime('2127681003841810652'), Math.floor(Date.parse('2026-12-01T08:27:36Z') / 1000));
});

test('terms met and unmet', () => {
  assert.deepEqual(unmetTerms(post, terms, '2127681003841810652'), []);
  assert.match(unmetTerms({ ...post, author: 'someone' }, terms, '2127681003841810652')[0], /posted by/);
  assert.match(unmetTerms({ ...post, mentions: [], text: 'x' , urls: [] }, terms, '2127681003841810652').join(), /missing link.*missing tag/);
});

const fake = (syn, fx) => async (url) => {
  const v = url.includes('syndication') ? syn : fx;
  if (v === 'down') return { ok: false, status: 503 };
  if (v === 404) return { ok: false, status: 404 };
  return { ok: true, status: 200, json: async () => v };
};
const synBody = { id_str: '1', text: post.text, user: { screen_name: 'nitesh_on_chain' }, entities: { urls: [{ url: 'x', expanded_url: post.urls[0] }], user_mentions: [{ screen_name: 'XLayerOfficial' }], hashtags: [] } };
const fxBody = { tweet: { id: '1', text: post.text, author: { screen_name: 'nitesh_on_chain' }, raw_text: { facets: [{ type: 'url', replacement: post.urls[0] }, { type: 'mention', original: 'XLayerOfficial' }] } } };

test('dual source decisions', async () => {
  const id = '2127681003841810652';
  assert.equal((await checkPost(id, terms, fake(synBody, fxBody))).outcome, 'pass');
  assert.equal((await checkPost(id, terms, fake(404, 404))).outcome, 'fail');
  assert.equal((await checkPost(id, terms, fake(synBody, 404))).outcome, 'inconclusive');
  assert.equal((await checkPost(id, terms, fake('down', fxBody))).outcome, 'inconclusive');
});
