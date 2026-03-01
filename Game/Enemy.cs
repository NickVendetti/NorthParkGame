namespace SouthParkSnowball.Game;

/// <summary>
/// AI states for each South Park kid.
/// The state machine drives their behaviour each game tick.
/// </summary>
public enum EnemyState { Patrol, Alert, Throw, Flee }

/// <summary>
/// One South Park kid — position, health, and AI all live in C#.
/// </summary>
public sealed class Enemy
{
    // ── Identity ────────────────────────────────────────────────────────────
    public int    Id       { get; }
    public string Name     { get; }
    public int    Points   { get; }        // score for hitting this kid
    public float  MaxHp    { get; }
    public float  SpeedMul { get; }        // movement speed multiplier

    // ── Runtime state ────────────────────────────────────────────────────────
    public bool  Alive    { get; private set; } = true;
    public float Hp       { get; private set; }
    public float X        { get; private set; }
    public float Z        { get; private set; }
    public float Rotation { get; private set; }  // Y-axis radians (facing direction)

    private EnemyState _state    = EnemyState.Patrol;
    private float      _stateTimer;
    private float      _throwCooldown;
    private bool       _throwingNow;   // single-frame flag for animation
    private float      _stunTimer;     // seconds remaining stunned from golden snowball

    // Patrol waypoints (set around spawn)
    private readonly float _spawnX, _spawnZ;
    private float _waypointX, _waypointZ;
    private const float PatrolRadius   = 4f;
    private const float DetectRadius   = 11f;
    private const float ThrowRadius    = 9f;
    private const float FleeHpPercent  = 0.25f;
    private const float BaseSpeed      = 1.8f;

    // Building collision boxes (set by GameEngine)
    private static List<(float MinX, float MaxX, float MinZ, float MaxZ)> _buildings = new();
    public static void SetBuildings(List<(float, float, float, float)> b) => _buildings = b;

    public Enemy(int id, string name, float spawnX, float spawnZ,
                 int points, float maxHp, float speedMul)
    {
        Id = id; Name = name; Points = points;
        MaxHp = maxHp; Hp = maxHp; SpeedMul = speedMul;
        _spawnX = spawnX; _spawnZ = spawnZ;
        X = spawnX; Z = spawnZ;
        PickNewWaypoint(new Random(id));
    }

    // ── Per-frame update ────────────────────────────────────────────────────
    public bool Update(float dt, float px, float pz, Random rng,
                       out Snowball? thrownBall)
    {
        thrownBall = null;
        _throwingNow = false;

        if (!Alive) return false;

        // Stunned by a golden snowball — freeze in place
        if (_stunTimer > 0)
        {
            _stunTimer -= dt;
            return false;
        }

        _stateTimer    -= dt;
        _throwCooldown -= dt;

        float distToPlayer = Dist(X, Z, px, pz);

        // ── State transitions ───────────────────────────────────────────────
        _state = _state switch
        {
            EnemyState.Patrol when distToPlayer < DetectRadius            => EnemyState.Alert,
            EnemyState.Alert  when distToPlayer >= DetectRadius           => EnemyState.Patrol,
            EnemyState.Alert  when distToPlayer < ThrowRadius             => EnemyState.Throw,
            EnemyState.Throw  when distToPlayer >= ThrowRadius            => EnemyState.Alert,
            EnemyState.Throw  when Hp / MaxHp < FleeHpPercent             => EnemyState.Flee,
            EnemyState.Flee   when Hp / MaxHp >= FleeHpPercent            => EnemyState.Alert,
            _ => _state
        };

        // ── Behaviour per state ─────────────────────────────────────────────
        switch (_state)
        {
            case EnemyState.Patrol:
                MoveToward(_waypointX, _waypointZ, dt, BaseSpeed * 0.5f * SpeedMul);
                if (Dist(X, Z, _waypointX, _waypointZ) < 0.5f || _stateTimer <= 0)
                {
                    PickNewWaypoint(rng);
                    _stateTimer = rng.NextSingle() * 3f + 2f;
                }
                break;

            case EnemyState.Alert:
                FaceTarget(px, pz);
                // Strafe side-to-side to look nervous
                float strafe = MathF.Sin(_stateTimer * 2f) * 1.5f * dt;
                TryMove(X + MathF.Cos(Rotation) * strafe,
                        Z - MathF.Sin(Rotation) * strafe);
                break;

            case EnemyState.Throw:
                FaceTarget(px, pz);
                // Keep slight distance
                if (distToPlayer < 4f)
                    MoveToward(X - (px - X) / distToPlayer, Z - (pz - Z) / distToPlayer,
                               dt, BaseSpeed * 0.6f * SpeedMul);

                if (_throwCooldown <= 0 && distToPlayer < ThrowRadius)
                {
                    thrownBall = ThrowAt(px, pz, rng);
                    _throwCooldown = rng.NextSingle() * 3f + 3f;  // 3–6 s between throws
                    _throwingNow   = true;
                }
                break;

            case EnemyState.Flee:
                // Run away from player
                float awayX = X + (X - px), awayZ = Z + (Z - pz);
                MoveToward(awayX, awayZ, dt, BaseSpeed * 1.35f * SpeedMul);
                break;
        }

        return _throwingNow;
    }

    // ── Take a snowball hit ──────────────────────────────────────────────────
    public void TakeDamage(float dmg)
    {
        if (!Alive) return;
        Hp -= dmg;
        if (Hp <= 0) { Hp = 0; Alive = false; }
    }

    /// <summary>Golden snowball hit — heavy damage + 3-second stun.</summary>
    public void TakeGoldenHit(float dmg)
    {
        if (!Alive) return;
        Hp -= dmg;
        _stunTimer = 3f;
        if (Hp <= 0) { Hp = 0; Alive = false; _stunTimer = 0; }
    }

    public void Respawn(Random rng)
    {
        Alive = true;
        Hp = MaxHp;
        X = _spawnX + (rng.NextSingle() - 0.5f) * 2f;
        Z = _spawnZ + (rng.NextSingle() - 0.5f) * 2f;
        _state = EnemyState.Patrol;
        _stateTimer = 2f;
        _throwCooldown = rng.NextSingle() * 2f + 1f;
    }

    // ── DTO for JavaScript ───────────────────────────────────────────────────
    public EnemyDto ToDto() => new()
    {
        Id       = Id,
        X        = X,
        Z        = Z,
        Rot      = Rotation,
        Alive    = Alive,
        Hp       = Hp,
        MaxHp    = MaxHp,
        Throwing = _throwingNow,
        Running  = _state == EnemyState.Flee,
        Stunned  = _stunTimer > 0,
        Name     = Name,
    };

    // ── Private helpers ──────────────────────────────────────────────────────
    private void MoveToward(float tx, float tz, float dt, float speed)
    {
        float dx = tx - X, dz = tz - Z;
        float d = MathF.Sqrt(dx * dx + dz * dz);
        if (d < 0.01f) return;
        FaceTarget(tx, tz);
        TryMove(X + dx / d * speed * dt, Z + dz / d * speed * dt);
    }

    private void FaceTarget(float tx, float tz)
    {
        Rotation = MathF.Atan2(tx - X, tz - Z);
    }

    private void TryMove(float nx, float nz)
    {
        // Arena bounds
        nx = Math.Clamp(nx, -19f, 19f);
        nz = Math.Clamp(nz, -19f, 19f);

        const float R = 0.5f;
        foreach (var b in _buildings)
        {
            if (nx + R > b.MinX && nx - R < b.MaxX &&
                nz + R > b.MinZ && nz - R < b.MaxZ)
                return;   // blocked
        }
        X = nx; Z = nz;
    }

    private Snowball ThrowAt(float px, float pz, Random rng)
    {
        float dx = px - X, dz = pz - Z;
        float d  = MathF.Sqrt(dx * dx + dz * dz);
        // Add some inaccuracy so kids aren't perfect shots
        float spread = (1f - Hp / MaxHp) < 0.5f ? 0.18f : 0.08f;
        float vx = dx / d * 10f + (rng.NextSingle() - 0.5f) * spread * 10f;
        float vz = dz / d * 10f + (rng.NextSingle() - 0.5f) * spread * 10f;
        return new Snowball(X, 1.4f, Z, vx, 5f, vz, isEnemy: true);
    }

    private void PickNewWaypoint(Random rng)
    {
        float angle = rng.NextSingle() * MathF.PI * 2f;
        float dist  = rng.NextSingle() * PatrolRadius;
        _waypointX  = _spawnX + MathF.Cos(angle) * dist;
        _waypointZ  = _spawnZ + MathF.Sin(angle) * dist;
    }

    private static float Dist(float ax, float az, float bx, float bz)
    {
        float dx = ax - bx, dz = az - bz;
        return MathF.Sqrt(dx * dx + dz * dz);
    }
}
