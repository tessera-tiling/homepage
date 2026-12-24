export const layoutCount = Object.keys(import.meta.glob('../../assets/app/layouts/*.svg')).length;

export const groups = [
  ['group.arrange', [1, 8, 13, 14, 3]],
  ['group.input', [2, 15, 10, 16]],
  ['group.monitors', [4, 17, 18, 19]],
  ['group.rules', [7, 20]],
  ['group.settings', [5, 6, 21, 22]],
  ['group.tools', [11, 12, 23, 24]],
] as const;

export const limits: Partial<Record<number, string>> = {
  3: 'Pro',
  10: 'KDE Plasma · Xfce · macOS',
  14: 'KDE Plasma · Xfce',
  16: 'Xfce · macOS',
  19: 'GNOME · KDE Plasma · Xfce',
};

const all = 'GNOME · KDE Plasma · Xfce · macOS · Windows 11';
export const accessibility = [
  ['keyboard', all],
  ['contrast', 'GNOME · KDE Plasma · Windows 11'],
  ['motion', 'GNOME · Xfce · macOS'],
  ['order', all],
  ['names', 'macOS · Windows 11'],
] as const;
