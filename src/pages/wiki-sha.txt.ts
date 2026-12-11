import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import type { APIRoute } from 'astro';

// The wiki commit this build rendered. The site-pages workflow's scheduled run compares it with the wiki's
// current master and skips the build when they match. `wiki/.git` must exist so `git -C wiki` cannot fall
// through to the site repository and report its commit instead.
export const GET: APIRoute = () => {
  if (!existsSync('wiki/.git')) throw new Error('wiki-sha.txt: wiki/ is not a git checkout (run git submodule update --init wiki)');
  const sha = execFileSync('git', ['-C', 'wiki', 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`wiki-sha.txt: unexpected wiki HEAD "${sha}"`);
  return new Response(`${sha}\n`, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
};
