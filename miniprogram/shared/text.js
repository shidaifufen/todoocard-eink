// Some WeChat JS engines reject Unicode property escapes even in regex literals.
const han = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]|[\ud840-\ud888][\udc00-\udfff]/;
const separators = /[\s!-/:-@\[-`{-~\u00b7\u2000-\u206f\u3000-\u303f\uff01-\uff0f\uff1a-\uff20\uff3b-\uff40\uff5b-\uff65]/g;

export const hasHan = value => han.test(value);
export const stripSeparators = value => value.replace(separators, '');
