// Validity badge for an API key entry.

export function ValidityBadge({ valid }: { valid: boolean | null }) {
  if (valid === null) return <span className="badge neutral">unchecked</span>;
  return valid ? (
    <span className="badge good">valid</span>
  ) : (
    <span className="badge bad">invalid</span>
  );
}
