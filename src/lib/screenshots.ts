import type { ImageMetadata } from 'astro';

export type Profile = 'xfce-x11' | 'gnome-wayland' | 'plasma-wayland' | 'macos' | 'windows-11';
export type Theme = 'light' | 'dark';
export interface Shot { name: string; light?: ImageMetadata; dark?: ImageMetadata }
export interface ProfileShots { profile: Profile; shots: Shot[] }

const ORDER: Profile[] = ['xfce-x11', 'gnome-wayland', 'plasma-wayland', 'macos', 'windows-11'];

// Feature screens shown in the landing demo across all five platforms.
const LANDING = ['01-areas-e-janelas', '02-layouts', '03-regras', '05-atalhos'] as const;

const prototypeImages = import.meta.glob<ImageMetadata>(
  '../assets/screenshots/prototype/*/*/*.webp',
  { eager: true, import: 'default' },
);

const byKey = new Map<string, ImageMetadata>();
for (const [path, img] of Object.entries(prototypeImages)) {
  const key = path.replace(/^.*\/prototype\//, '').replace(/\.webp$/, '');
  byKey.set(key, img);
}

export function profileShots(_locale = 'en'): ProfileShots[] {
  const out: ProfileShots[] = [];
  for (const profile of ORDER) {
    const shots: Shot[] = [];
    for (const name of LANDING) {
      const light = byKey.get(`${profile}/light/${name}`);
      const dark = byKey.get(`${profile}/dark/${name}`);
      if (light || dark) shots.push({ name, light, dark });
    }
    if (shots.length) out.push({ profile, shots });
  }
  return out;
}
