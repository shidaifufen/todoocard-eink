import {cloudContent} from './miniplatform.js';
export const kinds = {
  acg: { name: '二次元图片', placeholder: '随机抽取，或输入竖屏、横屏', action: '抽取图片' },
  music: { name: '音乐封面', placeholder: '歌名、歌手或专辑' },
  movie: { name: '电影海报', placeholder: '简体、繁体或英文片名' },
  series: { name: '电视剧海报', placeholder: '例如 繁花、漫长的季节、Sherlock' },
  manga: { name: '动漫 / 漫画', placeholder: '例如 灌篮高手、葬送的芙莉莲、One Piece' },
  english: { name: '英语短语', placeholder: '例如 catch on、look forward to、放弃' },
  idiom: { name: '成语词条', placeholder: '例如 持之以恒，或搜索拼音' },
  rates: { name: '汇率速览', placeholder: '例如 USD、人民币，或 USD HKD', action: '更新汇率' },
  holidays: { name: '假日倒数', placeholder: '默认中国内地，也可输入香港、美国、日本', action: '查看假日' },
  earthquake: { name: '一周地震', placeholder: '按英文地区筛选，例如 Japan', action: '查看最新' },
  television: { name: '剧集档案', placeholder: '例如 Sherlock 或 The Office' },
};
export const defaultPhraseLayout = {
  inset: 28, markerWidth: 8, markerHeight: 16, markerGap: 10, headingSize: 21, bodyOffset: 32,
};
export async function loadPhraseLayout() {return defaultPhraseLayout;}
export const findItems = (kind,query='',provider='auto') => cloudContent('scene',{kind,query,provider});
export const randomItems = (kind,provider='auto') => cloudContent('scene',{kind,random:true,provider});
export async function songLyrics(track) {
  const reply=await cloudContent('lyrics',{track});
  return reply.lines || [];
}
