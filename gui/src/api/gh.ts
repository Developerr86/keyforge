import { runGhCmd } from './cli';

export interface GhRepoMetadata {
  name: string;
  description: string;
  stargazerCount: number;
  owner: {
    login: string;
  };
  primaryLanguage: {
    name: string;
  } | null;
}

export function parseGithubUrl(url: string): { owner: string; repo: string } | null {
  const cleaned = url.trim().replace(/\.git$/i, '').replace(/\/+$/, '');
  const match = cleaned.match(/github\.com[/:][ilogin]?[/:]*([^/]+)\/([^/]+)$/i);
  if (match) {
    return { owner: match[1], repo: match[2] };
  }
  return null;
}

export async function fetchRepoMetadata(repoUrl: string): Promise<GhRepoMetadata> {
  return runGhCmd(['repo', 'view', repoUrl, '--json', 'name,description,stargazerCount,owner,primaryLanguage']);
}

export async function fetchEnvExample(owner: string, repo: string): Promise<string> {
  try {
    const res = await runGhCmd(['api', `repos/${owner}/${repo}/contents/.env.example`]);
    if (res && res.content) {
      const base64 = res.content.replace(/\s+/g, '');
      return atob(base64);
    }
  } catch (e) {
    // Try .env.sample if .env.example fails
    try {
      const res = await runGhCmd(['api', `repos/${owner}/${repo}/contents/.env.sample`]);
      if (res && res.content) {
        const base64 = res.content.replace(/\s+/g, '');
        return atob(base64);
      }
    } catch {
      // ignore and throw original
    }
    throw e;
  }
  throw new Error('No .env.example found');
}
