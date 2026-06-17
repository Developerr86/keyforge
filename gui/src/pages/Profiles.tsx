// Profiles — an honest placeholder (Phase 4 §8.6 / Rule 9). No fake controls,
// no fake data. The nav slot is kept so the structure is ready when profiles ship.

export function Profiles() {
  return (
    <div className="page">
      <h1>Profiles</h1>
      <div className="placeholder-card">
        <div className="placeholder-icon">◔</div>
        <h2>Profiles are coming in a future release</h2>
        <p className="muted">
          Right now KeyForge uses one shared vault. Profiles — separate sets of keys for
          different contexts (work, a personal account, a specific client) — are on the roadmap.
        </p>
      </div>
    </div>
  );
}
