import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';

const wiki = defineCollection({
  loader: glob({
    base: './wiki',
    pattern: ['*.md', '!_*.md'],
    generateId: ({ entry }) => entry.replace(/\.md$/, ''),
  }),
});

export const collections = { wiki };
