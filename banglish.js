// Matches Bangla, English keywords and Banglish (dhonia -> ধনিয়া)
// Idea: compare consonant sounds only, because vowel spelling varies

const BN = {
  ক: 'k', খ: 'k', গ: 'g', ঘ: 'g', ঙ: 'ng', চ: 'c', ছ: 'c', জ: 'j', ঝ: 'j', ঞ: 'n',
  ট: 't', ঠ: 't', ড: 'd', ঢ: 'd', ণ: 'n', ত: 't', থ: 't', দ: 'd', ধ: 'd', ন: 'n',
  প: 'p', ফ: 'f', ব: 'b', ভ: 'b', ম: 'm', য: 'j', র: 'r', ল: 'l', শ: 's', ষ: 's',
  স: 's', হ: 'h', ড়: 'r', ঢ়: 'r', 'ৎ': 't', 'ং': 'ng',
};

const squeeze = (s) => s.replace(/(.)\1+/g, '$1');

const banglaSound = (word) => {
  const w = word
    .replace(/\u09AF\u09BC|\u09DF/g, '')        // য়
    .replace(/\u09A1\u09BC|\u09DC/g, 'র')       // ড়
    .replace(/\u09A2\u09BC|\u09DD/g, 'র')       // ঢ়
    .replace(/ক্ষ/g, 'খ');
  const start = /^[অ-ঔ]/.test(w) ? 'a' : '';    // আম -> am
  return squeeze(start + [...w].map((ch) => BN[ch] || '').join(''));
};

const latinSound = (word) => {
  const w = word
    .replace(/chh|ch/g, 'c').replace(/kkh|kh/g, 'k').replace(/gh/g, 'g')
    .replace(/jh/g, 'j').replace(/th/g, 't').replace(/dh/g, 'd')
    .replace(/ph/g, 'f').replace(/bh|v/g, 'b').replace(/sh/g, 's')
    .replace(/z/g, 'j').replace(/q/g, 'k').replace(/x/g, 'ks');
  const start = /^[aeiou]/.test(w) ? 'a' : '';
  return squeeze(start + w.replace(/[^a-z]|[aeiouyw]/g, ''));
};

const clean = (text) =>
  String(text || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

const matchProduct = (product, searchText) => {
  const text = clean(`${product.name} ${product.keywords || ''}`);
  const sounds = clean(product.name).split(' ').map(banglaSound).filter(Boolean);

  return clean(searchText).split(' ').every((word) => {
    if (text.includes(word)) return true;          // Bangla or keyword
    if (!/^[a-z]+$/.test(word)) return false;
    const s = latinSound(word);
    // one sound must match whole word, longer can be typed partly
    return sounds.some((n) => (s.length > 1 ? n.startsWith(s) : n === s));
  });
};

module.exports = matchProduct;