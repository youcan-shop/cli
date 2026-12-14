import type { Theme } from '@/types';
import { LISTING_FILE_TYPES } from '@/constants';
import { Filesystem, Path } from '@youcan/cli-kit';
import * as Jsonc from 'jsonc-parser';

export function isListingType(type: string): type is typeof LISTING_FILE_TYPES[number] {
  return (LISTING_FILE_TYPES as readonly string[]).includes(type);
}

export async function overrides(theme: Theme, type: string, name: string): Promise<boolean> {
  return theme.listing != null
    && isListingType(type)
    && Filesystem.exists(Path.resolve(theme.root, 'listings', theme.listing, type, name));
}

export async function settings(theme: Theme): Promise<string> {
  const raw = await Filesystem.readFile(Path.resolve(theme.root, 'config', 'settings_data.json'), { encoding: 'utf8' }) as string;
  const preset = Object.keys(Jsonc.parse(raw)?.presets ?? {}).find(name => handleize(name) === theme.listing);

  if (preset == null) {
    throw new Error(`Preset "${theme.listing}" not found in config/settings_data.json`);
  }

  return Jsonc.applyEdits(raw, Jsonc.modify(raw, ['current'], preset, {}));
}

function handleize(name: string): string {
  return name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
}
