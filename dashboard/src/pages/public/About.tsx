import { useLang } from '../../lib/i18n.tsx';
import type { Lang } from '../../lib/strings.ts';

/** The feeds read by the scraper (FEEDS in track_funding_news.py). */
const SOURCES: [string, string][] = [
  ['Tech.eu', 'https://tech.eu'], ['Sifted', 'https://sifted.eu'], ['EU-Startups', 'https://www.eu-startups.com'],
  ['Maddyness', 'https://www.maddyness.com'], ['a16z', 'https://a16z.substack.com'], ['Scaling Europe', 'https://scalingeurope.substack.com'],
];

interface Content {
  title: string; lead: string;
  goalT: string; goal: string;
  howT: string; steps: [string, string][];
  figT: string; fig: string;
  srcT: string; src: string;
  limT: string; lim: string;
}

const TEXT: Record<Lang, Content> = {
  en: {
    title: 'About NumDeal',
    lead: 'NumDeal follows startup funding rounds, mostly European, and turns scattered news into clear, comparable company profiles.',
    goalT: 'The goal',
    goal: 'Funding news is spread over many outlets, repeated from one to the next, and often vague about the numbers. NumDeal brings it together in one place: who raised, how much, at what valuation, with which investors, and where the information comes from.',
    howT: 'How it works',
    steps: [
      ['Collect', 'Twice a day, new articles from the sources below are read automatically.'],
      ['Detect', 'An AI model spots the funding rounds and extracts only what the article states. Several articles about the same round are grouped together.'],
      ['List', 'Each detected round appears in “Latest rounds” with links to the original articles, marked “not yet verified”.'],
      ['Verify', 'A person checks the rounds one by one, corrects them if needed, and removes the wrong ones. Company profiles only change at this step.'],
    ],
    figT: 'How to read the figures',
    fig: 'An estimate is never shown as an exact number: “~” marks an estimate, “$8–15B” a range, “$850M+” a minimum. The month shown next to a figure is when it was true. “Not disclosed” means no reliable figure was found.',
    srcT: 'Sources',
    src: 'NumDeal reads the public feeds of:',
    limT: 'Good to know',
    lim: 'The information comes from press articles and may be incomplete, out of date or wrong. It is provided for information only and is not investment advice.',
  },
  fr: {
    title: 'À propos de NumDeal',
    lead: 'NumDeal suit les levées de fonds de startups, surtout européennes, et transforme des actualités dispersées en fiches de sociétés claires et comparables.',
    goalT: "L'objectif",
    goal: "Les actualités sur les levées de fonds sont réparties entre de nombreux médias, répétées de l'un à l'autre, et souvent floues sur les chiffres. NumDeal les rassemble en un seul endroit : qui a levé, combien, à quelle valorisation, avec quels investisseurs, et d'où vient l'information.",
    howT: 'Comment ça marche',
    steps: [
      ['Collecter', 'Deux fois par jour, les nouveaux articles des sources ci-dessous sont lus automatiquement.'],
      ['Détecter', "Une IA repère les levées de fonds et n'extrait que ce que l'article indique. Plusieurs articles sur la même levée sont regroupés."],
      ['Lister', "Chaque levée détectée apparaît dans « Derniers tours » avec les liens vers les articles d'origine, marquée « non vérifiée »."],
      ['Vérifier', "Une personne contrôle les levées une par une, les corrige si besoin et retire les mauvaises. Les fiches de sociétés ne changent qu'à cette étape."],
    ],
    figT: 'Comment lire les chiffres',
    fig: "Une estimation n'est jamais affichée comme un chiffre exact : « ~ » indique une estimation, « $8–15B » une fourchette, « $850M+ » un minimum. Le mois affiché à côté d'un chiffre est celui où il était vrai. « Non communiqué » signifie qu'aucun chiffre fiable n'a été trouvé.",
    srcT: 'Sources',
    src: 'NumDeal lit les flux publics de :',
    limT: 'Bon à savoir',
    lim: "Les informations proviennent d'articles de presse et peuvent être incomplètes, dépassées ou erronées. Elles sont données à titre indicatif et ne constituent pas un conseil en investissement.",
  },
};

export default function About() {
  const { L, lang } = useLang();
  const t = TEXT[lang];
  return (
    <main className="page">
      <div className="about">
        <div>
          <div className="kicker">{L.about}</div>
          <h1>{t.title}</h1>
          <p className="lead">{t.lead}</p>
        </div>
        <section><h2>{t.goalT}</h2><p>{t.goal}</p></section>
        <section>
          <h2>{t.howT}</h2>
          <ol>{t.steps.map(([h, p]) => <li key={h}><h3>{h}</h3><p>{p}</p></li>)}</ol>
        </section>
        <section><h2>{t.figT}</h2><p>{t.fig}</p></section>
        <section>
          <h2>{t.srcT}</h2>
          <p style={{ marginBottom: 14 }}>{t.src}</p>
          <div className="chips">{SOURCES.map(([n, u]) => <a key={n} className="chip" href={u} target="_blank" rel="noopener noreferrer">{n} ↗</a>)}</div>
        </section>
        <section><h2>{t.limT}</h2><p>{t.lim}</p></section>
      </div>
    </main>
  );
}
