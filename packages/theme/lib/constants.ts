import type { Metadata } from './types';

export const THEME_CONFIG_FILENAME = 'youcan.theme.json';

export const THEME_FILE_TYPES: Array<keyof Metadata> = [
  'layouts',
  'sections',
  'locales',
  'assets',
  'snippets',
  'config',
  'templates',
  'blocks',
  'listings',
];

export const THEME_FOLDER_ALIASES: Record<string, typeof THEME_FILE_TYPES[number]> = {
  layout: 'layouts',
};

export const LISTING_FILE_TYPES = ['templates', 'sections'] as const;

export const THEME_GLOB = `{{${[...THEME_FILE_TYPES.filter(t => t !== 'listings'), ...Object.keys(THEME_FOLDER_ALIASES)].join(',')}}/*,listings/*/{${LISTING_FILE_TYPES.join(',')}}/*}`;
