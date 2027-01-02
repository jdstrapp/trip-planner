// An address as the iPhone Itinerary shows it (owner, Jan 2, 2027): plain letters, with the common
// Vietnamese address words in English. For display only: the saved address never changes.
// Fixed rules, no AI.

/** Vietnamese words in front of a name, as the English word behind it ('Chợ Bến Thành' → 'Ben Thanh Market'). */
const WORDS: [vietnamese: string, english: string][] = [
  ['Thành phố', 'City'],
  ['TP\\.', 'City'],
  ['Công trường', 'Square'],
  ['Quảng trường', 'Square'],
  ['Đại lộ', 'Blvd'],
  ['Đường', 'St'],
  ['Đ\\.', 'St'],
  ['Hẻm', 'Alley'],
  ['Ngách', 'Alley'],
  ['Ngõ', 'Lane'],
  ['Thị trấn', 'Town'],
  ['Thị xã', 'Town'],
  ['Phường', 'Ward'],
  ['Quận', 'District'],
  ['Huyện', 'District'],
  ['Xã', 'Commune'],
  ['Ấp', 'Hamlet'],
  ['Tỉnh', 'Province'],
  ['Chợ', 'Market'],
];
/** Each with an optional house number in front. Accents must match: 'Phương' is a name, 'Phường' a ward. */
const RULES = WORDS.map(([vi, en]) => ({ re: new RegExp(`^(\\S*\\d\\S*\\s+)?${vi}(?:\\s+|$)(.*)$`, 'iu'), en }));

/** Names with a usual English form; compared in plain letters, as the whole part. */
const NAMES: Record<string, string> = {
  'ho chi minh': 'Ho Chi Minh City',
  'ha noi': 'Hanoi',
  'sai gon': 'Saigon',
  'cong xa paris': 'Paris Commune',
};

const plain = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFC');

const named = (s: string) => {
  const p = plain(s).trim();
  return NAMES[p.toLowerCase()] ?? p;
};

function plainPart(part: string): string {
  const s = part.replace(/^Số\s+(?=\d)/iu, '').replace(/(\d)\s*[號号]/g, '$1');
  for (const { re, en } of RULES) {
    const m = s.match(re);
    if (!m) continue;
    const number = m[1] ?? '';
    const name = named(m[2]);
    if (!name) return number.trim(); // the word alone ('Phường') says nothing
    // 'District 1' and 'Lane 12', but 'Ba Dinh District'.
    const text = /^\d+\S*$/.test(name) && en !== 'St' ? `${en} ${name}` : name.endsWith(` ${en}`) ? name : `${name} ${en}`;
    return number + text;
  }
  return named(s);
}

/** '10-12 Lê Lợi, Quận 1, Hồ Chí Minh 70000, Vietnam' → '10-12 Le Loi, District 1, Ho Chi Minh City'. */
export function plainAddress(address: string | null | undefined): string {
  let parts = (address ?? '').normalize('NFC').split(',').map((p) => p.trim()).filter(Boolean);
  // In Vietnam the country and the postal code are left out, unless there is nothing else.
  if (parts.length > 1 && /^viet ?nam$/i.test(plain(parts[parts.length - 1]))) {
    parts = parts.slice(0, -1);
    parts[parts.length - 1] = parts[parts.length - 1].replace(/\s+\d{5,6}$/, '');
  }
  const out: string[] = [];
  for (const p of parts.map(plainPart)) if (p && p !== out[out.length - 1]) out.push(p);
  return out.join(', ');
}
