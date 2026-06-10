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

// ---------------------------------------------------------------------------
// Phase 2 — full provider registry
//
// The Phase 1 PROVIDER_HINTS above stay as-is (env.ts and clone.ts depend on
// them). This richer registry adds VALUE patterns + canonical env var names +
// aliases, used by the classification (classify.ts) and matching (match.ts)
// engines. All providers here are api-keys.
// ---------------------------------------------------------------------------

export interface ProviderEntry {
  /** Stable id, e.g. 'openai'. */
  name: string;
  displayName: string;
  category: 'api-keys';
  /** Patterns matched against the VALUE itself. */
  valuePatterns: RegExp[];
  /**
   * Uppercase tokens matched against the *tokenized* var name
   * (e.g. 'OPENAI', 'OPEN AI'). Matched as whole words.
   */
  namePatterns: string[];
  /** Canonical env var names this provider is known by. */
  envVarNames: string[];
  /** Alternate env var names (still this provider). */
  aliases: string[];
}

/**
 * Order matters for VALUE matching: more specific prefixes come first so a
 * generic prefix doesn't steal a match. In particular anthropic (`sk-ant-`)
 * MUST precede openai (`sk-`).
 */
export const PROVIDERS: ProviderEntry[] = [
  {
    name: 'anthropic',
    displayName: 'Anthropic',
    category: 'api-keys',
    valuePatterns: [/^sk-ant-[a-zA-Z0-9_-]{20,}$/],
    namePatterns: ['ANTHROPIC', 'CLAUDE'],
    envVarNames: ['ANTHROPIC_API_KEY'],
    aliases: ['CLAUDE_API_KEY'],
  },
  {
    name: 'openai',
    displayName: 'OpenAI',
    category: 'api-keys',
    // Allow `-`/`_` so modern project keys (sk-proj-…) still match.
    valuePatterns: [/^sk-[a-zA-Z0-9_-]{20,}$/],
    namePatterns: ['OPENAI', 'OPEN AI'],
    envVarNames: ['OPENAI_API_KEY'],
    aliases: ['OPENAI_KEY', 'OPEN_AI_KEY'],
  },
  {
    name: 'stripe',
    displayName: 'Stripe',
    category: 'api-keys',
    valuePatterns: [/^(sk|pk|rk)_(live|test)_[a-zA-Z0-9]{16,}$/],
    namePatterns: ['STRIPE'],
    envVarNames: ['STRIPE_SECRET_KEY', 'STRIPE_PUBLISHABLE_KEY'],
    aliases: ['STRIPE_API_KEY', 'STRIPE_KEY'],
  },
  {
    name: 'github',
    displayName: 'GitHub',
    category: 'api-keys',
    valuePatterns: [/^gh[pousr]_[a-zA-Z0-9]{36,}$/],
    namePatterns: ['GITHUB', 'GH'],
    envVarNames: ['GITHUB_TOKEN'],
    aliases: ['GH_TOKEN', 'GITHUB_PAT'],
  },
  {
    name: 'gemini',
    displayName: 'Google Gemini',
    category: 'api-keys',
    valuePatterns: [/^AIza[a-zA-Z0-9_-]{35}$/],
    namePatterns: ['GEMINI', 'GOOGLE AI'],
    envVarNames: ['GEMINI_API_KEY'],
    aliases: ['GOOGLE_AI_KEY', 'GOOGLE_API_KEY'],
  },
  {
    name: 'supabase',
    displayName: 'Supabase',
    category: 'api-keys',
    valuePatterns: [/^eyJ[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+\.[a-zA-Z0-9_-]+$/],
    namePatterns: ['SUPABASE'],
    envVarNames: ['SUPABASE_KEY', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_KEY'],
    aliases: ['SUPABASE_SERVICE_ROLE_KEY'],
  },
  {
    name: 'huggingface',
    displayName: 'Hugging Face',
    category: 'api-keys',
    valuePatterns: [/^hf_[a-zA-Z0-9]{34,}$/],
    namePatterns: ['HUGGINGFACE', 'HUGGING FACE', 'HF'],
    envVarNames: ['HF_TOKEN'],
    aliases: ['HUGGINGFACE_TOKEN', 'HUGGINGFACEHUB_API_TOKEN'],
  },
  {
    name: 'groq',
    displayName: 'Groq',
    category: 'api-keys',
    valuePatterns: [/^gsk_[a-zA-Z0-9]{40,}$/],
    namePatterns: ['GROQ'],
    envVarNames: ['GROQ_API_KEY'],
    aliases: [],
  },
  {
    name: 'replicate',
    displayName: 'Replicate',
    category: 'api-keys',
    valuePatterns: [/^r8_[a-zA-Z0-9]{32,}$/],
    namePatterns: ['REPLICATE'],
    envVarNames: ['REPLICATE_API_TOKEN'],
    aliases: ['REPLICATE_API_KEY'],
  },
  {
    name: 'sendgrid',
    displayName: 'SendGrid',
    category: 'api-keys',
    valuePatterns: [/^SG\.[a-zA-Z0-9_-]{20,}\.[a-zA-Z0-9_-]{20,}$/],
    namePatterns: ['SENDGRID'],
    envVarNames: ['SENDGRID_API_KEY'],
    aliases: [],
  },
  {
    name: 'twilio',
    displayName: 'Twilio',
    category: 'api-keys',
    valuePatterns: [/^SK[a-zA-Z0-9]{32}$/],
    namePatterns: ['TWILIO'],
    envVarNames: ['TWILIO_AUTH_TOKEN', 'TWILIO_API_KEY'],
    aliases: ['TWILIO_API_SECRET'],
  },
  {
    name: 'aws',
    displayName: 'AWS',
    category: 'api-keys',
    valuePatterns: [/^AKIA[A-Z0-9]{16}$/],
    namePatterns: ['AWS'],
    envVarNames: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'],
    aliases: ['AWS_SESSION_TOKEN'],
  },
  {
    // Name-based only: a bare 24-char token is far too generic to value-match
    // without flooding everything with false positives.
    name: 'vercel',
    displayName: 'Vercel',
    category: 'api-keys',
    valuePatterns: [],
    namePatterns: ['VERCEL'],
    envVarNames: ['VERCEL_TOKEN'],
    aliases: ['VERCEL_API_TOKEN'],
  },
];

const PROVIDER_BY_NAME = new Map(PROVIDERS.map((p) => [p.name, p]));

/** Look up a provider entry by its id (e.g. 'openai'). */
export function getProvider(name: string): ProviderEntry | undefined {
  return PROVIDER_BY_NAME.get(name);
}

/** Match a raw secret VALUE against known provider value patterns. */
export function detectProviderByValue(value: string): ProviderEntry | null {
  const v = value.trim();
  for (const provider of PROVIDERS) {
    if (provider.valuePatterns.some((re) => re.test(v))) return provider;
  }
  return null;
}

/**
 * Match an env var NAME against provider name patterns / known env var names.
 * Used both for type detection and (via {@link findProviderByEnvName}) matching.
 */
export function detectProviderByName(envVarName: string): ProviderEntry | null {
  const spaced = ` ${tokenize(envVarName).toUpperCase()} `;
  const upper = envVarName.toUpperCase();
  for (const provider of PROVIDERS) {
    if (provider.envVarNames.includes(upper) || provider.aliases.includes(upper)) {
      return provider;
    }
    if (provider.namePatterns.some((tok) => spaced.includes(` ${tok} `))) {
      return provider;
    }
  }
  return null;
}

/**
 * Resolve a provider whose canonical name or alias exactly equals this env var
 * name (case-insensitive). Used by the clone matcher for alias matching.
 */
export function findProviderByEnvName(envVarName: string): ProviderEntry | null {
  const upper = envVarName.toUpperCase();
  for (const provider of PROVIDERS) {
    if (provider.envVarNames.some((n) => n.toUpperCase() === upper)) return provider;
    if (provider.aliases.some((n) => n.toUpperCase() === upper)) return provider;
  }
  return null;
}
