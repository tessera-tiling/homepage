// Windows 10 and 11 share a compatibility string. Only client hints can
// distinguish the system and architecture well enough to pick an installer.
export async function desktopPackage(browser) {
  const hints = browser.userAgentData;
  if (hints?.mobile || /Android|Mobile|iPhone|iPad|iPod/i.test(browser.userAgent)) return;
  if (browser.maxTouchPoints === 0 &&
      (hints ? hints.platform === 'macOS' : browser.platform === 'MacIntel' && /Macintosh/.test(browser.userAgent))) return 'dmg';
  if (hints?.platform !== 'Windows') return;
  const { architecture, bitness, platformVersion } =
    await hints.getHighEntropyValues(['architecture', 'bitness', 'platformVersion']);
  const major = Number(platformVersion?.split('.')[0]);
  if (!Number.isInteger(major) || major < 13 || bitness !== '64') return;
  if (architecture === 'x86') return 'msi-x64';
  if (architecture === 'arm') return 'msi-arm64';
}
