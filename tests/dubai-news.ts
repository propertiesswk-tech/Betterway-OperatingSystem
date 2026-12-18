// Offline check of the hub news bulletin parser (no network).
import assert from 'node:assert/strict'
import { decodeEntities, mergeNews, parseRss } from '../src/server/lib/dubai-news'
import { isHubApplyOrigin } from '../src/server/routes/partner-portal'

const xml = `<rss><channel>
<item><title>Dubai home prices climb 5% &amp; rents ease - Gulf News</title><link>https://news.example/a</link><pubDate>Tue, 15 Dec 2026 08:00:00 GMT</pubDate><source url="https://gulfnews.com">Gulf News</source></item>
<item><title><![CDATA[EIBOR steady as CBUAE holds base rate]]></title><link>https://news.example/b</link><pubDate>Wed, 16 Dec 2026 08:00:00 GMT</pubDate><source url="x">The National</source></item>
<item><title>Bad link item</title><link>javascript:alert(1)</link></item>
<item><title>&lt;b&gt;Tagged&lt;/b&gt; property headline for testing - Khaleej Times</title><link>https://news.example/c</link></item>
</channel></rss>`

const items = parseRss(xml, 'Property')
assert.equal(items.length, 3, 'drops non-https links')
assert.equal(items[0].title, 'Dubai home prices climb 5% & rents ease')
assert.equal(items[0].source, 'Gulf News')
assert.equal(items[1].title, 'EIBOR steady as CBUAE holds base rate')
assert.equal(items[2].title, 'Tagged property headline for testing', 'strips markup')
assert.equal(items[2].source, 'Khaleej Times')
assert.equal(mergeNews([[{ ...items[0], title: 'Leader sends National Day message' }]]).length, 0, 'drops off-topic headlines')
assert.equal(decodeEntities('A &#38; B &#x26; C'), 'A & B & C')

const merged = mergeNews([items, [{ ...items[0], topic: 'Mortgages' }]])
assert.equal(merged.length, 3, 'dedupes same headline')
assert.equal(merged[0].url, 'https://news.example/b', 'newest first')

assert.ok(isHubApplyOrigin('https://hub.betterwaymortgages.ae', true))
assert.ok(isHubApplyOrigin('https://os.betterwaymortgages.ae/', true))
assert.ok(!isHubApplyOrigin('https://evil.example', true))
assert.ok(!isHubApplyOrigin('https://hub.betterwaymortgages.ae.evil.com', true))
assert.ok(!isHubApplyOrigin('http://localhost:5173', true))
assert.ok(isHubApplyOrigin('http://localhost:5173', false))
assert.ok(!isHubApplyOrigin('', false))
console.log('PASS: hub news parser + apply origin guard')

// Release lookup must pick the newest APK when older files stay on the release.
const { newestReleaseAsset } = await import('../src/server/routes/app-download')
const rel = [{ name: 'Betterway-Mortgages-Android-v4.3.1.apk' }, { name: 'Betterway-Mortgages-Android-v4.3.10.aab' }, { name: 'Betterway-Mortgages-Android-v4.3.2.apk' }, { name: 'Betterway-Mortgages-Android-v4.3.10.apk' }]
assert.equal(newestReleaseAsset(rel, '.apk')?.name, 'Betterway-Mortgages-Android-v4.3.10.apk')
assert.equal(newestReleaseAsset(rel.slice(0, 3), '.apk')?.name, 'Betterway-Mortgages-Android-v4.3.2.apk')
assert.equal(newestReleaseAsset([], '.apk'), undefined)
console.log('PASS: newest release asset picker')
