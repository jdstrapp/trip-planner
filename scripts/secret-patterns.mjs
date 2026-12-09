// Patterns for credentials that must never appear in the static web build.
// The Supabase URL and publishable key (sb_publishable_...) are public by design and allowed.

const PATTERNS = [
  { name: 'Supabase secret key', re: /sb_secret_[A-Za-z0-9_-]{10,}/g },
  { name: 'Anthropic API key', re: /sk-ant-[A-Za-z0-9_-]{10,}/g },
  { name: 'Private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  { name: 'Database connection string with password', re: /postgres(?:ql)?:\/\/[^:\s/]+:[^@\s]+@/g },
];

const JWT = /eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{8,})\.[A-Za-z0-9_-]{8,}/g;

function decodeJwtPayload(segment) {
  try {
    const json = Buffer.from(segment.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
    return JSON.parse(json);
  } catch {
    return null;
  }
}

/** Returns a list of { name, sample } findings for the given text. */
export function findSecrets(text) {
  const findings = [];
  for (const { name, re } of PATTERNS) {
    for (const m of text.matchAll(re)) {
      findings.push({ name, sample: `${m[0].slice(0, 14)}…` });
    }
  }
  for (const m of text.matchAll(JWT)) {
    const payload = decodeJwtPayload(m[1]);
    if (payload && payload.role === 'service_role') {
      findings.push({ name: 'Supabase service_role JWT', sample: `${m[0].slice(0, 14)}…` });
    }
  }
  return findings;
}
