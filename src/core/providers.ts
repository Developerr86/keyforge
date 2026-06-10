// A lightweight registry mapping env-var names to known providers.
// Phase 1 only uses this to *label* detected keys ("looks like an OpenAI key").
// No network calls, no validation — that arrives in Phase 2.

export interface ProviderHint {
  id: string;
  label: string;
  /** Matches against the env var NAME (case-insensitive). */
  namePattern: RegExp;
}

// Patterns are matched against the env var name split into tokens, e.g.
// "OPENAI_API_KEY" → "OPENAI API KEY". This keeps `\b` boundaries working even
// though `_` is a word character (so /\bOPENAI\b/ would otherwise fail on
// "OPENAI_API_KEY"). Use space-separated forms in the patterns below.
export const PROVIDER_HINTS: ProviderHint[] = [
  { id: 'anthropic', label: 'Anthropic', namePattern: /\b(ANTHROPIC|CLAUDE)\b/i },
  { id: 'openai', label: 'OpenAI', namePattern: /\bOPENAI\b/i },
  { id: 'github', label: 'GitHub', namePattern: /\bGITHUB\b|\bGH\b\s+\b(TOKEN|PAT|KEY)\b/i },
  { id: 'google', label: 'Google / Gemini', namePattern: /\b(GOOGLE|GEMINI|GCP)\b/i },
  { id: 'groq', label: 'Groq', namePattern: /\bGROQ\b/i },
  { id: 'huggingface', label: 'Hugging Face', namePattern: /\b(HUGGINGFACE|HF)\b/i },
  { id: 'replicate', label: 'Replicate', namePattern: /\bREPLICATE\b/i },
  { id: 'supabase', label: 'Supabase', namePattern: /\bSUPABASE\b/i },
  { id: 'vercel', label: 'Vercel', namePattern: /\bVERCEL\b/i },
  { id: 'stripe', label: 'Stripe', namePattern: /\bSTRIPE\b/i },
  { id: 'aws', label: 'AWS', namePattern: /\bAWS\b\s+\b(ACCESS|SECRET|SESSION)\b/i },
  { id: 'cloudflare', label: 'Cloudflare', namePattern: /\b(CLOUDFLARE|CF)\b\s+\b(API|TOKEN|KEY)\b/i },
  { id: 'sentry', label: 'Sentry', namePattern: /\bSENTRY\b/i },
  { id: 'mongodb', label: 'MongoDB', namePattern: /\b(MONGO|MONGODB)\b/i },
  { id: 'postgres', label: 'PostgreSQL', namePattern: /\b(POSTGRES|POSTGRESQL|DATABASE)\b/i },
];

/** Split an env var name into space-separated tokens for boundary matching. */
function tokenize(envVarName: string): string {
  return envVarName.replace(/[^A-Za-z0-9]+/g, ' ').trim();
}

/** Return the provider id for an env var name, or null if unrecognised. */
export function detectProvider(envVarName: string): string | null {
  const tokens = tokenize(envVarName);
  for (const hint of PROVIDER_HINTS) {
    if (hint.namePattern.test(tokens)) return hint.id;
  }
  return null;
}

/**
 * Heuristic: does this env var name look like a secret/credential
 * (as opposed to a plain config value like PORT or NODE_ENV)?
 */
export function looksLikeSecret(envVarName: string): boolean {
  return /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|API|AUTH|CREDENTIAL|DSN|PRIVATE|ACCESS|CLIENT_ID|CLIENT_SECRET|WEBHOOK|_URL|_URI)\b/i.test(
    envVarName,
  );
}
