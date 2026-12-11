import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import en from '../i18n/en.json';

export const STATES = [
  'candidate',
  'spike-proven',
  'implemented-unverified',
  'verified',
  'supported',
  'experimental',
  'blocked',
  'rejected',
] as const;
export type EvidenceState = (typeof STATES)[number];

export interface Profile {
  profile_id: string;
  system: string;
  version: string | null;
  session: string | null;
  arch: string | null;
  integration: string | null;
  evidence_state: EvidenceState;
  operations: string[];
}

// The manifest is a copy of the app repo's (see README). SUPPORT_MANIFEST points the build at a copy (negative test).
const file = () => process.env.SUPPORT_MANIFEST ?? resolve('src/data/support-manifest.yaml');
const known = (value: unknown) => (typeof value === 'string' && value.trim() !== '' && value !== 'pendente' ? value : null);

/** Profiles of src/data/support-manifest.yaml. Throws on a state or profile the site has no text for. */
export function loadProfiles(): Profile[] {
  const doc = parse(readFileSync(file(), 'utf8')) as { perfis: Record<string, unknown>[] };
  return doc.perfis.map((p) => {
    const id = String(p.profile_id);
    const state = String(p.estado_de_evidencia);
    if (!(STATES as readonly string[]).includes(state)) throw new Error(`support-manifest: profile ${id} has unknown estado_de_evidencia "${state}"`);
    for (const key of [`platform.profile.${id}.name`, `platform.profile.${id}.integration`, `platform.state.${state}`]) {
      if (!(key in en)) throw new Error(`support-manifest: no catalog key ${key} (profile ${id}, state ${state})`);
    }
    return {
      profile_id: id,
      system: String(p.os),
      version: known(p.versao_do_wm),
      session: known(p.sessao),
      arch: known(p.arquitetura),
      integration: known(p.versao_da_integracao_ou_protocolo),
      evidence_state: state as EvidenceState,
      operations: Array.isArray(p.operacoes) ? (p.operacoes as string[]) : [],
    };
  });
}
