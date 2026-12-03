import test from 'node:test';
import assert from 'node:assert/strict';
import {tryProviders} from '../web/online/providers.js';
const moduleURL=new URL('../web/online/sources.js',import.meta.url);
test('Browser source selection tries NetEase before Apple and preserves fallback information',async()=>{
 const previous=globalThis.fetch,calls=[];
 globalThis.fetch=async address=>{const url=new URL(address);calls.push(url);if(url.hostname!=='itunes.apple.com')throw Error('NetEase offline');return new Response(JSON.stringify({results:[{trackName:'晴天',artistName:'周杰伦',artworkUrl100:'https://is1-ssl.mzstatic.com/image/cover/100x100bb.jpg'}]}),{headers:{'Content-Type':'application/json'}});};
 try{const sources=await import(moduleURL.href+'?test=music');const items=await sources.findItems('music','晴天','netease');assert.equal(items[0].source,'Apple Music');assert.equal(items[0].requestProvider.requested,'netease');assert.equal(items[0].requestProvider.fallback,true);assert.equal(calls.length,2);assert.equal(calls[0].searchParams.get('q'),'晴天');}finally{globalThis.fetch=previous;}
});
test('A browser provider preference does not suppress backup retries',async()=>{
 const calls=[];const result=await tryProviders('manga','anilist',async id=>{calls.push(id);if(id==='anilist')throw Error('offline');return ['豆瓣封面'];});assert.deepEqual(calls,['anilist','douban']);assert.equal(result.value[0],'豆瓣封面');
});

test('Random music uses different search terms and skips recent tracks before choosing a result',async()=>{
  const {randomItems,mediaKeys,rememberMedia,recentRank}=await import(moduleURL);
  const oldFetch=globalThis.fetch;
  const calls=[];
  globalThis.fetch=async address=>{
    const url=new URL(address);
    calls.push(url.searchParams.get('term'));
    const record = (trackName, artistName) => ({trackName,artistName,
      artworkUrl100:'https://is1-ssl.mzstatic.com/image/cover/100x100bb.jpg'});
    return new Response(JSON.stringify({results:[record('Ｄay！','Band'),record('Night','Band')]}));
  };
  try {
    let firstTerm;
    const entries = await randomItems('music','apple',{onTerm:term=>{firstTerm=term;}});
    const rows = rememberMedia([], mediaKeys('music',entries[0]));
    const hits = await randomItems('music','apple',{previousTerm:firstTerm,
      excludeRecent:item=>recentRank(rows,mediaKeys('music',item))>=0});
    assert.equal(hits[0].title,'Night');
    assert.equal(hits.length,1);
    assert.ok(calls.every(Boolean));
    assert.notEqual(calls[0],calls[1]);
  } finally { globalThis.fetch=oldFetch; }
});

test('Movie identity matches provider IDs, translated aliases and release years where available',async()=>{
  const {mediaKeys,recentRank,rememberMedia}=await import(moduleURL);
  const one=mediaKeys('movie',{id:'movie:tt1375666',title:'Inception',year:'2010'});
  const another=mediaKeys('movie',{id:'movie:wmdb:3541415',imdbId:'tt1375666',title:'盗梦空间',originalTitle:'Inception',year:'2010'});
  const recent=rememberMedia([],one);
  assert.equal(recentRank(recent,another),0);
  assert.equal(recentRank(recent,mediaKeys('movie',{title:'INCEPTION！',year:2010})),0);
  assert.equal(recentRank(recent,mediaKeys('movie',{title:'Inception',year:'2027'})),-1);
  assert.equal(rememberMedia(recent,another).length,1);
});
