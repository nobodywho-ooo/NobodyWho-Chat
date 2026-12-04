import i18next from 'i18next';

import en from '../../../i18n/locales/en.json';
import da from '../../../i18n/locales/da.json';
import fr from '../../../i18n/locales/fr.json';
import es from '../../../i18n/locales/es.json';
import pt from '../../../i18n/locales/pt.json';
import { catalogueTagLabel } from '../catalogueTagLabel';

const locales = { en, da, fr, es, pt };

// Every tag the model catalogue sends today.
const CATALOGUE_TAGS = [
  'Agentic capabilities',
  'Any language',
  'Best',
  'Clever',
  'Danish',
  'European',
  'Experimental',
  'Great First Pick',
  'Hands-free',
  'Needs big context size',
  'Powerful',
  'Recommended',
  'Simple tasks',
  'SOTA',
];

const i18n = i18next.createInstance();

beforeAll(() =>
  i18n.init({
    resources: Object.fromEntries(
      Object.entries(locales).map(([lng, translation]) => [
        lng,
        { translation },
      ]),
    ),
    fallbackLng: false,
    interpolation: { escapeValue: false },
  }),
);

test.each(Object.keys(locales))('every catalogue tag is translated (%s)', lng => {
  const t = i18n.getFixedT(lng);

  for (const tag of CATALOGUE_TAGS) {
    const label = catalogueTagLabel(tag, t);
    expect(label).not.toMatch(/^components\./);
    expect(label.length).toBeGreaterThan(0);
  }
});

test('shows the English catalogue text in English', () => {
  const t = i18n.getFixedT('en');
  CATALOGUE_TAGS.forEach(tag => expect(catalogueTagLabel(tag, t)).toBe(tag));
});

test('shows an unknown tag as the catalogue wrote it', () => {
  expect(catalogueTagLabel('Brand new', i18n.getFixedT('fr'))).toBe(
    'Brand new',
  );
});
