// The hand-curated list behind public/library/catalogue.json. Everything else in the catalogue (composer, lyricist,
// arranger, rights, key, parts, size, hash) is read from the file itself by the generator, so it cannot drift.
// Every path is inside OpenScore/Lieder at LIBRARY_COMMIT, whose LICENSE.txt is CC0 1.0.

export const LIBRARY_REPO_NAME = 'OpenScore Lieder';
export const LIBRARY_REPO_URL = 'https://github.com/OpenScore/Lieder';
export const LIBRARY_COMMIT = '38c5db510224d9facdc4b08d741fc788cfb58ea8';
export const LIBRARY_LICENCE = 'CC0 1.0';
export const LIBRARY_LICENCE_URL = 'https://creativecommons.org/publicdomain/zero/1.0/';

export interface LibrarySourceItem {
  /** Lower case ASCII words joined by hyphens. */
  id: string;
  title: string;
  altTitles: string[];
  /** Hymn tune name, for hymn tunes. These art songs have none. */
  tune: string | null;
  category: string[];
  /** Path inside the repository at LIBRARY_COMMIT. */
  path: string;
}

export const LIBRARY_SOURCES: readonly LibrarySourceItem[] = [
  {
    id: 'christbaum',
    title: 'Christbaum',
    altTitles: ['The Christmas tree', 'Weihnachtslieder Op.8 no.1'],
    tune: null,
    category: ['Christmas', 'Sacred song'],
    path: 'scores/Cornelius,_Peter/Weihnachtslieder,_Op.8/1_Christbaum/lc7006856.mxl',
  },
  {
    id: 'die-koenige',
    title: 'Die Könige',
    altTitles: ['Die Koenige', 'The Kings', 'Weihnachtslieder Op.8 no.3'],
    tune: null,
    category: ['Christmas', 'Sacred song'],
    path: 'scores/Cornelius,_Peter/Weihnachtslieder,_Op.8/3a_Die_Könige/lc7011202.mxl',
  },
  {
    id: 'simeon',
    title: 'Simeon',
    altTitles: ['Weihnachtslieder Op.8 no.4'],
    tune: null,
    category: ['Christmas', 'Sacred song'],
    path: 'scores/Cornelius,_Peter/Weihnachtslieder,_Op.8/4_Simeon/lc7018964.mxl',
  },
  {
    id: 'christkind',
    title: 'Christkind',
    altTitles: ['The Christ child', 'Weihnachtslieder Op.8 no.6'],
    tune: null,
    category: ['Christmas', 'Sacred song'],
    path: 'scores/Cornelius,_Peter/Weihnachtslieder,_Op.8/6_Christkind/lc7019290.mxl',
  },
  {
    id: 'cornelius-wiegenlied',
    title: 'Wiegenlied (Cornelius)',
    altTitles: ['Cradle song', 'Lullaby', '6 Lieder Op.1 no.3'],
    tune: null,
    category: ['Lullaby', 'Art song'],
    path: 'scores/Cornelius,_Peter/6_Lieder,_Op.1/3_Wiegenlied/lc5054946.mxl',
  },
  {
    id: 'bitten',
    title: 'Bitten',
    altTitles: ['Prayer', 'Gellert Lieder Op.48 no.1'],
    tune: null,
    category: ['Sacred song'],
    path: 'scores/Beethoven,_Ludwig_van/6_Lieder,_Op.48/1_Bitten/lc5115311.mxl',
  },
  {
    id: 'die-ehre-gottes-aus-der-natur',
    title: 'Die Ehre Gottes aus der Natur',
    altTitles: ['The Glory of God in Nature', 'Op.48 no.4'],
    tune: null,
    category: ['Sacred song'],
    path: 'scores/Beethoven,_Ludwig_van/6_Lieder,_Op.48/4_Die_Ehre_Gottes_aus_der_Natur/lc5121134.mxl',
  },
  {
    id: 'gottes-macht-und-vorsehung',
    title: 'Gottes Macht und Vorsehung',
    altTitles: ["God's power and providence", 'Op.48 no.5'],
    tune: null,
    category: ['Sacred song'],
    path: 'scores/Beethoven,_Ludwig_van/6_Lieder,_Op.48/5_Gottes_Macht_und_Vorsehung/lc5121692.mxl',
  },
  {
    id: 'brahms-wiegenlied',
    title: 'Wiegenlied (Brahms)',
    altTitles: ['Lullaby', 'Cradle song', 'Guten Abend, gut Nacht', 'Op.49 no.4'],
    tune: null,
    category: ['Lullaby', 'Evening'],
    path: 'scores/Brahms,_Johannes/5_Lieder,_Op.49/4_Wiegenlied/lc5701612.mxl',
  },
  {
    id: 'abenddaemmerung',
    title: 'Abenddämmerung',
    altTitles: ['Abenddaemmerung', 'Twilight', 'Op.49 no.5'],
    tune: null,
    category: ['Evening', 'Art song'],
    path: 'scores/Brahms,_Johannes/5_Lieder,_Op.49/5_Abenddämmerung/lc4978492.mxl',
  },
  {
    id: 'kinkel-wiegenlied',
    title: 'Wiegenlied (Kinkel)',
    altTitles: ['Cradle song', 'Lullaby', 'Op.15 no.3'],
    tune: null,
    category: ['Lullaby', 'Art song'],
    path: 'scores/Kinkel,_Johanna/6_Lieder,_Op.15/3_Wiegenlied/lc6247576.mxl',
  },
  {
    id: 'abendfeier',
    title: 'Abendfeier',
    altTitles: ['Evening celebration', 'Op.8 no.4'],
    tune: null,
    category: ['Evening', 'Art song'],
    path: 'scores/Kinkel,_Johanna/6_Gedichte,_Op.8/4_Abendfeier/lc6137812.mxl',
  },
  {
    id: 'le-beau-wiegenlied',
    title: 'Wiegenlied (Le Beau)',
    altTitles: ['Cradle song', 'Lullaby', 'Op.7 no.5'],
    tune: null,
    category: ['Lullaby', 'Art song'],
    path: 'scores/Le_Beau,_Luise_Adolpha/5_Lieder,_Op.7/5_Wiegenlied/lc6577137.mxl',
  },
  {
    id: 'niederlaendisches-wiegenlied',
    title: 'Niederländisches Wiegenlied',
    altTitles: ['Niederlaendisches Wiegenlied', 'Dutch lullaby', 'Op.1 no.2'],
    tune: null,
    category: ['Lullaby', 'Art song'],
    path: 'scores/Faisst,_Clara_Mathilda/4_Lieder,_Op.1/2_Niederländisches_Wiegenlied/lc6260377.mxl',
  },
  {
    id: 'des-mueden-abendlied',
    title: 'Des Müden Abendlied',
    altTitles: ['Des Mueden Abendlied', "The weary one's evening song", 'Op.26 no.4'],
    tune: null,
    category: ['Evening', 'Art song'],
    path: 'scores/Franz,_Robert/6_Gesänge,_Op.26/4_Des_Müden_Abendlied/lc6805149.mxl',
  },
  {
    id: 'abendglocken',
    title: 'Abendglocken',
    altTitles: ['Evening bells'],
    tune: null,
    category: ['Evening', 'Art song'],
    path: 'scores/Mayer,_Emilie/2_Gesänge/1_Abendglocken/lc5823419.mxl',
  },
  {
    id: 'des-baches-wiegenlied',
    title: 'Des Baches Wiegenlied',
    altTitles: ["The brook's lullaby", 'Die schöne Müllerin no.20', 'D.795'],
    tune: null,
    category: ['Lullaby', 'Art song'],
    path: 'scores/Schubert,_Franz/Die_schöne_Müllerin,_D.795/20_Des_Baches_Wiegenlied/lc4985931.mxl',
  },
  {
    id: 'ellens-gesang-iii',
    title: 'Ellens Gesang III (Ave Maria)',
    altTitles: ['Ave Maria', 'D.839', 'Op.52 no.6'],
    tune: null,
    category: ['Sacred song'],
    path: 'scores/Schubert,_Franz/Op.52/6_Ellens_Gesang_III,_D.839_(Ave_Maria)/lc6389103.mxl',
  },
  {
    id: 'abendbild',
    title: 'Abendbild',
    altTitles: ['Evening picture', 'Op.10 no.3'],
    tune: null,
    category: ['Evening', 'Art song'],
    path: 'scores/Hensel,_Fanny/5_Lieder,_Op.10/3_Abendbild/lc4919798.mxl',
  },
  {
    id: 'an-laura',
    title: 'An Laura',
    altTitles: ['To Laura'],
    tune: null,
    category: ['Art song'],
    path: 'scores/Schröter,_Corona/25_Lieder/03_An_Laura/lc6019054.mxl',
  },
  {
    id: 'der-winter',
    title: 'Der Winter',
    altTitles: ['Winter'],
    tune: null,
    category: ['Art song'],
    path: 'scores/Schröter,_Corona/25_Lieder/21_Der_Winter/lc6053913.mxl',
  },
  {
    id: 'an-eine-blume',
    title: 'An eine Blume',
    altTitles: ['To a flower'],
    tune: null,
    category: ['Art song'],
    path: 'scores/Schröter,_Corona/25_Lieder/22_An_eine_Blume/lc6053984.mxl',
  },
  {
    id: 'mollys-abschied',
    title: 'Mollys Abschied',
    altTitles: ["Molly's farewell", 'Op.52 no.5'],
    tune: null,
    category: ['Art song'],
    path: 'scores/Beethoven,_Ludwig_van/8_Lieder,_Op.52/5_Mollys_Abschied/lc6491411.mxl',
  },
  {
    id: 'an-einer-freundin-geburtstag',
    title: 'An einer Freundin Geburtstag',
    altTitles: ['To a friend on her birthday'],
    tune: null,
    category: ['Art song'],
    path: 'scores/Schröter,_Corona/25_Lieder/19_An_einer_Freundin_Geburtstag/lc6051638.mxl',
  },
];

function encodedPath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}

export function permalinkFor(path: string): string {
  return `${LIBRARY_REPO_URL}/blob/${LIBRARY_COMMIT}/${encodedPath(path)}`;
}
