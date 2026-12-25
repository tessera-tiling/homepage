import { REPO_URL } from './links';

// One search-index row: [pageId, pageTitle, heading, anchor, text, lang], built by search.json.ts.
export type SearchRow = [string, string, string, string, string, string];

export type SidebarGroup = 'start' | 'use' | 'platforms' | 'reference' | 'contribute';

// Sidebar order is also the previous/next order. Unknown pages land in Use.
export const sidebarGroups: { key: SidebarGroup; pages: string[] }[] = [
  { key: 'start', pages: ['Home', 'install', 'user-guide'] },
  {
    key: 'use',
    pages: ['preferences', 'layouts', 'layout-suggestions', 'rules', 'shortcuts', 'tray-and-hud', 'accessibility', 'custom-layouts', 'ai-agents', 'start-at-login', 'sync', 'window-sessions', 'context-profiles', 'tessera-pro'],
  },
  {
    key: 'platforms',
    pages: ['profile-xfce-x11', 'profile-gnome-wayland', 'profile-kde-plasma-wayland', 'profile-macos', 'profile-windows', 'Support'],
  },
  { key: 'reference', pages: ['configuration', 'cli-and-diagnostics', 'shortcuts-reference', 'settings-reference', 'commands-reference', 'upgrading', 'troubleshooting-xfce', 'faq', 'comparison'] },
  { key: 'contribute', pages: ['architecture', 'ui-architecture', 'development', 'adding-a-backend'] },
];

export const wikiRepoUrl = `${REPO_URL}/wiki`;
