// Countries: flags, regions, and reading a country out of text.
// Companies store their country as text (companies.hq_country, e.g. "France").
// Nothing here changes data.
import type { Lang } from './strings.ts';

export type Region = 'europe' | 'us' | 'canada' | 'latam' | 'asia' | 'mideast' | 'africa' | 'oceania';
export const REGIONS: Region[] = ['europe', 'us', 'canada', 'latam', 'asia', 'mideast', 'africa', 'oceania'];
const REGION_NAME: Record<Region, { en: string; fr: string }> = {
  europe: { en: 'Europe', fr: 'Europe' },
  us: { en: 'United States', fr: 'États-Unis' },
  canada: { en: 'Canada', fr: 'Canada' },
  latam: { en: 'Latin America', fr: 'Amérique latine' },
  asia: { en: 'Asia', fr: 'Asie' },
  mideast: { en: 'Middle East', fr: 'Moyen-Orient' },
  africa: { en: 'Africa', fr: 'Afrique' },
  oceania: { en: 'Oceania', fr: 'Océanie' },
};
export const regionName = (r: Region, lang: Lang) => REGION_NAME[r][lang];

interface Country { code: string; region: Region; en: string; fr: string; adjectives: string[]; places: string[] }

// code | region | English name | French name | adjectives | other names and cities
const DATA = `
FR|europe|France|France|French,français,française|Paris,Lyon,Grenoble,Lille,Toulouse,Bordeaux,Nantes,Marseille,Montpellier,Rennes,Strasbourg,Sophia Antipolis,Aix-en-Provence
DE|europe|Germany|Allemagne|German|Berlin,Munich,Hamburg,Cologne,Frankfurt,Leipzig,Dresden,Stuttgart,Düsseldorf,Freiburg,Karlsruhe,Aachen,Darmstadt,Heidelberg,Bremen,Potsdam,Nuremberg,Hanover
GB|europe|United Kingdom|Royaume-Uni|British,Scottish,Welsh,English|UK,U.K.,Britain,Great Britain,England,Scotland,Wales,London,Oxford,Cambridge,Manchester,Bristol,Edinburgh,Glasgow,Leeds,Birmingham,Southampton,Belfast,Liverpool,Cardiff,Newcastle,Sheffield,Nottingham,York
NL|europe|Netherlands|Pays-Bas|Dutch|The Netherlands,Holland,Amsterdam,Rotterdam,Eindhoven,Delft,Utrecht,The Hague,Leiden,Groningen,Enschede,Wageningen
BE|europe|Belgium|Belgique|Belgian|Brussels,Antwerp,Ghent,Leuven,Liège
LU|europe|Luxembourg|Luxembourg|Luxembourgish|
CH|europe|Switzerland|Suisse|Swiss|Zurich,Zürich,Geneva,Lausanne,Basel,Bern,Zug,St. Gallen,Lugano
AT|europe|Austria|Autriche|Austrian|Vienna,Graz,Linz,Innsbruck,Salzburg
ES|europe|Spain|Espagne|Spanish,Catalan|Madrid,Barcelona,Bilbao,Seville,Málaga,Malaga,Zaragoza,San Sebastián
PT|europe|Portugal|Portugal|Portuguese|Lisbon,Porto,Braga,Coimbra
IT|europe|Italy|Italie|Italian|Milan,Rome,Turin,Bologna,Florence,Naples,Trento,Padua,Pisa
IE|europe|Ireland|Irlande|Irish|Dublin,Cork,Galway
DK|europe|Denmark|Danemark|Danish|Copenhagen,Aarhus,Odense
SE|europe|Sweden|Suède|Swedish|Stockholm,Gothenburg,Malmö,Uppsala,Lund,Linköping
NO|europe|Norway|Norvège|Norwegian|Oslo,Bergen,Trondheim,Stavanger
FI|europe|Finland|Finlande|Finnish|Helsinki,Espoo,Tampere,Turku,Oulu
IS|europe|Iceland|Islande|Icelandic|Reykjavik,Reykjavík
EE|europe|Estonia|Estonie|Estonian|Tallinn,Tartu
LV|europe|Latvia|Lettonie|Latvian|Riga
LT|europe|Lithuania|Lituanie|Lithuanian|Vilnius,Kaunas
PL|europe|Poland|Pologne|Polish|Warsaw,Kraków,Krakow,Wrocław,Wroclaw,Gdańsk,Gdansk,Poznań,Poznan
CZ|europe|Czech Republic|Tchéquie|Czech|Czechia,Prague,Brno
SK|europe|Slovakia|Slovaquie|Slovak|Bratislava
SI|europe|Slovenia|Slovénie|Slovenian|Ljubljana
HU|europe|Hungary|Hongrie|Hungarian|Budapest
RO|europe|Romania|Roumanie|Romanian|Bucharest,Cluj-Napoca,Cluj
BG|europe|Bulgaria|Bulgarie|Bulgarian|Sofia
GR|europe|Greece|Grèce|Greek|Athens,Thessaloniki
CY|europe|Cyprus|Chypre|Cypriot|Nicosia,Limassol
MT|europe|Malta|Malte|Maltese|Valletta
HR|europe|Croatia|Croatie|Croatian|Zagreb
RS|europe|Serbia|Serbie|Serbian|Belgrade,Novi Sad
BA|europe|Bosnia and Herzegovina|Bosnie-Herzégovine|Bosnian|Sarajevo
MK|europe|North Macedonia|Macédoine du Nord|Macedonian|Skopje
AL|europe|Albania|Albanie|Albanian|Tirana
MD|europe|Moldova|Moldavie|Moldovan|Chișinău
UA|europe|Ukraine|Ukraine|Ukrainian|Kyiv,Kiev,Lviv
LI|europe|Liechtenstein|Liechtenstein||Vaduz
MC|europe|Monaco|Monaco|Monegasque|
TR|mideast|Turkey|Turquie|Turkish|Türkiye,Istanbul,Ankara,Izmir
IL|mideast|Israel|Israël|Israeli|Tel Aviv,Jerusalem,Haifa
AE|mideast|United Arab Emirates|Émirats arabes unis|Emirati|UAE,Dubai,Abu Dhabi
SA|mideast|Saudi Arabia|Arabie saoudite|Saudi|Riyadh,Jeddah
QA|mideast|Qatar|Qatar|Qatari|Doha
US|us|United States|États-Unis|American|USA,US,U.S.,United States of America,San Francisco,New York,Palo Alto,Boston,Los Angeles,Seattle,Austin,Chicago,Silicon Valley,California,Texas,Miami,Denver,Washington,Mountain View,Menlo Park,San Diego
CA|canada|Canada|Canada|Canadian|Toronto,Montreal,Montréal,Vancouver,Ottawa,Waterloo,Calgary,Quebec
BR|latam|Brazil|Brésil|Brazilian|São Paulo,Sao Paulo,Rio de Janeiro
MX|latam|Mexico|Mexique|Mexican|Mexico City,Monterrey,Guadalajara
AR|latam|Argentina|Argentine|Argentinian|Buenos Aires
CL|latam|Chile|Chili|Chilean|
CO|latam|Colombia|Colombie|Colombian|Bogotá,Bogota,Medellín
PE|latam|Peru|Pérou|Peruvian|Lima
UY|latam|Uruguay|Uruguay|Uruguayan|Montevideo
IN|asia|India|Inde|Indian|Bangalore,Bengaluru,Mumbai,New Delhi,Delhi,Hyderabad
CN|asia|China|Chine|Chinese|Beijing,Shanghai,Shenzhen,Hangzhou
HK|asia|Hong Kong|Hong Kong||
TW|asia|Taiwan|Taïwan|Taiwanese|Taipei
JP|asia|Japan|Japon|Japanese|Tokyo,Osaka
KR|asia|South Korea|Corée du Sud|South Korean,Korean|Korea,Seoul
SG|asia|Singapore|Singapour|Singaporean|
ID|asia|Indonesia|Indonésie|Indonesian|Jakarta
VN|asia|Vietnam|Viêt Nam|Vietnamese|Hanoi,Ho Chi Minh City
TH|asia|Thailand|Thaïlande|Thai|Bangkok
MY|asia|Malaysia|Malaisie|Malaysian|Kuala Lumpur
PH|asia|Philippines|Philippines|Filipino|Manila
PK|asia|Pakistan|Pakistan|Pakistani|Karachi,Lahore
AM|asia|Armenia|Arménie|Armenian|Yerevan
GE|asia|Georgia|Géorgie||Tbilisi
KZ|asia|Kazakhstan|Kazakhstan|Kazakh|Almaty,Astana
ZA|africa|South Africa|Afrique du Sud|South African|Cape Town,Johannesburg
NG|africa|Nigeria|Nigeria|Nigerian|Lagos
KE|africa|Kenya|Kenya|Kenyan|Nairobi
EG|africa|Egypt|Égypte|Egyptian|Cairo
MA|africa|Morocco|Maroc|Moroccan|Casablanca
TN|africa|Tunisia|Tunisie|Tunisian|Tunis
GH|africa|Ghana|Ghana|Ghanaian|Accra
AU|oceania|Australia|Australie|Australian|Sydney,Melbourne,Brisbane,Perth
NZ|oceania|New Zealand|Nouvelle-Zélande|New Zealander|Auckland,Wellington
`;

const list = (s: string) => s.split(',').map((x) => x.trim()).filter(Boolean);
const COUNTRIES: Country[] = DATA.trim().split('\n').map((line) => {
  const [code, region, en, fr, adj, places] = line.split('|');
  return { code, region: region as Region, en, fr, adjectives: list(adj), places: [en, ...list(places)] };
});
const BY_CODE = new Map(COUNTRIES.map((c) => [c.code, c]));

const BY_NAME = new Map<string, string>();
for (const c of COUNTRIES) for (const n of [c.code, c.en, c.fr, ...c.places]) BY_NAME.set(n.toLowerCase(), c.code);

/** "France", "france", "FR" or "Royaume-Uni" -> country code. null when unknown or empty. */
export const countryCode = (name: string | null | undefined): string | null => BY_NAME.get((name ?? '').trim().toLowerCase()) ?? null;

export const countryName = (code: string, lang: Lang) => BY_CODE.get(code)?.[lang] ?? code;
/** The English name, as stored in companies.hq_country. */
export const storedCountryName = (code: string) => BY_CODE.get(code)?.en ?? '';
export const regionOf = (code: string | null): Region | null => (code ? BY_CODE.get(code)?.region ?? null : null);

/** "FR" -> 🇫🇷 */
export const flagOf = (code: string) => String.fromCodePoint(...[...code].map((l) => 0x1f1e6 + l.charCodeAt(0) - 65));

/** Every country name in English, for the country field's suggestions. */
export const COUNTRY_NAMES = COUNTRIES.map((c) => c.en).sort((a, b) => a.localeCompare(b));

// ---------------------------------------------------------------------------
// Reading the country of a detection out of the article text.
// Deliberately narrow: only phrases that say where THE COMPANY is from
// ("Munich-based", "Swedish legal AI company", "London's Perry AI"). Merely
// mentioning a country ("expands into Germany") is not enough: no flag is
// better than a wrong one.
// ---------------------------------------------------------------------------

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const alt = (words: string[]) => [...words].sort((a, b) => b.length - a.length).map(esc).join('|');
const PLACE_CODE = new Map<string, string>();
const ADJ_CODE = new Map<string, string>();
for (const c of COUNTRIES) {
  for (const p of c.places) PLACE_CODE.set(p, c.code);
  for (const a of c.adjectives) ADJ_CODE.set(a, c.code);
}
const PLACES = alt([...PLACE_CODE.keys()]);
const ADJS = alt([...ADJ_CODE.keys()]);
const NOUN = 'start-?ups?|scale-?ups?|compan(?:y|ies)|spin-?outs?|spin-?offs?|unicorn|firm|developer|manufacturer|provider|platform|maker|producer|pioneer|operator|neobank|bank|insurer|studio|lab|group|retailer|brand|fintech|insurtech|deeptech|medtech|biotech|edtech|healthtech|proptech|legaltech|spacetech|defencetech|climatetech|agritech|foodtech|techbio';
const L0 = '(?<![\\p{L}\\p{N}-])';
const R0 = '(?![\\p{L}\\p{N}])';

const BASED = new RegExp(`${L0}(${PLACES})[-‑ ]based${R0}|(?:based|headquartered) in (${PLACES})${R0}`, 'u');
const ADJ_START = new RegExp(`^(?:The |A |An )?(${ADJS})${R0}(?! (?:investors?|VCs?|funds?|government|state|army|military))`, 'u');
const ADJ_NOUN = new RegExp(`(?<!(?:by|with|from|for|and|of|into) (?:the |a )?)${L0}(${ADJS}) (?:[^\\s,.;:]+ ){0,4}?(?:${NOUN})${R0}`, 'iu');
const NOUN_FR = /(?:start-?up|pépite|licorne|fintech|société|entreprise|medtech|biotech|deeptech|scale-?up) (?:[^\s,.;:]+ )?(?:français|française)(?![\p{L}])/iu;

const isUpper = (s: string) => /^\p{Lu}/u.test(s);
const adj = (m: RegExpExecArray | null) => (m && isUpper(m[1]) ? ADJ_CODE.get(m[1]) ?? null : null);
const based = (m: RegExpExecArray | null) => (m ? PLACE_CODE.get(m[1] ?? m[2]) ?? null : null);

/** Country code stated by the article for this company, or null. */
export function countryFromText(company: string | null | undefined, summary: string | null | undefined, titles: (string | null | undefined)[]): string | null {
  const texts = [summary, ...titles].filter((t): t is string => !!t);
  const first = (company ?? '').trim().split(/\s+/)[0];
  const possessive = first ? new RegExp(`${L0}(${PLACES})['’]s? (?:[^\\s,.;:]+ ){0,3}?${esc(first)}`, 'u') : null;
  const tests: ((t: string) => string | null)[] = [
    (t) => based(BASED.exec(t)),
    (t) => adj(ADJ_START.exec(t)),
    (t) => { const m = possessive?.exec(t); return m ? PLACE_CODE.get(m[1]) ?? null : null; },
    (t) => adj(ADJ_NOUN.exec(t)),
    (t) => (NOUN_FR.test(t) ? 'FR' : null),
  ];
  for (const test of tests) for (const t of texts) { const code = test(t); if (code) return code; }
  return null;
}
