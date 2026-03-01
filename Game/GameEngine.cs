namespace SouthParkSnowball.Game;

/// <summary>
/// The heart of the game — runs entirely in C# via WebAssembly.
/// JavaScript handles rendering; C# handles everything else:
///   enemy AI · snowball physics · hit detection · scoring · wave management
/// </summary>
public sealed class GameEngine
{
    // ── Game state ───────────────────────────────────────────────────────────
    private List<Enemy>    _enemies       = new();
    private List<Snowball> _playerBalls   = new();
    private List<Snowball> _enemyBalls    = new();
    private List<Snowball> _goldenBalls   = new();   // special yellow snowballs
    private float          _playerHp      = 200f;
    private int            _score;
    private int            _snowballCount = 20;
    private int            _goldenCount   = 5;       // Bentley starts with 5 golden snowballs
    private int            _wave          = 1;
    private bool           _waveClearFlag;

    // Reload
    private bool  _reloading        = false;
    private float _reloadTimer      = 0f;
    private const float ReloadDuration = 2f;    // seconds to reload

    // Hit-box radius per target type
    private const float EnemyHitRadius    = 0.85f;
    private const float GoldenSplashRadius = 3f;    // AOE radius for golden snowball
    private const float PlayerHitRadius   = 0.55f;
    private const float PlayerHitHeight   = 2.0f;

    // Building AABB list (shared with enemy pathfinding)
    private static readonly List<(float MinX, float MaxX, float MinZ, float MaxZ)> Buildings = new()
    {
        ( 7f, 13f,  4f, 11f),   // Cartman's house
        (-13f, -7f,  4f, 10f),  // Stan's house
        ( 7f, 12f, -11f, -4f),  // Kyle's house
        (-13f, -7f, -10f, -4f), // Kenny's trailer
        (-3f,  3f,  13f,  19f), // Butters' house
        (-7f,  7f, -19f, -12f), // South Park Elementary
    };

    private readonly Random _rng = new(42);

    // ── Public API ───────────────────────────────────────────────────────────

    public void Reset()
    {
        Enemy.SetBuildings(Buildings);

        _playerHp      = 200f;
        _score         = 0;
        _snowballCount = 20;
        _goldenCount   = 5;
        _wave          = 1;
        _waveClearFlag = false;
        _reloading     = false;
        _reloadTimer   = 0f;

        _playerBalls.Clear();
        _enemyBalls.Clear();
        _goldenBalls.Clear();
        _enemies = CreateEnemies(_wave);
    }

    /// <summary>Called once per animation frame by JavaScript.</summary>
    public GameUpdate Tick(InputState input)
    {
        float dt = Math.Clamp(input.Dt, 0f, 0.05f);

        var effects = new List<HitEffect>();

        // ── Reload logic ──────────────────────────────────────────────────
        if (input.ReloadRequest && !_reloading && _snowballCount < 20)
        {
            _reloading   = true;
            _reloadTimer = ReloadDuration;
        }

        if (_reloading)
        {
            _reloadTimer -= dt;
            if (_reloadTimer <= 0f)
            {
                _snowballCount = 20;
                _reloading     = false;
            }
        }

        float reloadProgress = _reloading ? 1f - (_reloadTimer / ReloadDuration) : 0f;

        // ── Update enemies ────────────────────────────────────────────────
        foreach (var enemy in _enemies)
        {
            if (!enemy.Alive) continue;
            enemy.Update(dt, input.PlayerX, input.PlayerZ, _rng, out var thrown);
            if (thrown is not null)
                _enemyBalls.Add(thrown);
        }

        // ── Player throws normal snowball (left-click) ────────────────────
        if (input.ThrewSnowball && _snowballCount > 0 && !_reloading)
        {
            _snowballCount--;
            _playerBalls.Add(new Snowball(
                input.PlayerX, 1.5f, input.PlayerZ,
                input.ThrowDirX * 14f,
                input.ThrowDirY * 14f + 3.5f,
                input.ThrowDirZ * 14f,
                isEnemy: false));
        }

        // ── Player throws golden snowball (Q key) ─────────────────────────
        if (input.ThrewGolden && _goldenCount > 0)
        {
            _goldenCount--;
            _goldenBalls.Add(new Snowball(
                input.PlayerX, 1.5f, input.PlayerZ,
                input.ThrowDirX * 18f,   // golden balls fly faster
                input.ThrowDirY * 18f + 2f,
                input.ThrowDirZ * 18f,
                isEnemy: false));
        }

        // ── Update & check normal player snowballs ────────────────────────
        for (int i = _playerBalls.Count - 1; i >= 0; i--)
        {
            var ball = _playerBalls[i];
            ball.Update(dt);

            if (!ball.Active) { _playerBalls.RemoveAt(i); continue; }

            foreach (var enemy in _enemies)
            {
                if (!enemy.Alive) continue;
                float dx = ball.X - enemy.X, dz = ball.Z - enemy.Z;
                if (MathF.Sqrt(dx * dx + dz * dz) < EnemyHitRadius && ball.Y is > 0f and < 2.5f)
                {
                    enemy.TakeDamage(30f);
                    ball.Active = false;
                    _score += enemy.Alive ? 25 : enemy.Points;
                    effects.Add(new HitEffect { X = ball.X, Y = ball.Y, Z = ball.Z, Who = enemy.Name });
                    break;
                }
            }

            if (!ball.Active) _playerBalls.RemoveAt(i);
        }

        // ── Update & check golden snowballs ───────────────────────────────
        for (int i = _goldenBalls.Count - 1; i >= 0; i--)
        {
            var ball = _goldenBalls[i];
            ball.Update(dt);

            if (!ball.Active) { _goldenBalls.RemoveAt(i); continue; }

            // Check direct hit (centre enemy)
            bool directHit = false;
            foreach (var enemy in _enemies)
            {
                if (!enemy.Alive) continue;
                float dx = ball.X - enemy.X, dz = ball.Z - enemy.Z;
                if (MathF.Sqrt(dx * dx + dz * dz) < EnemyHitRadius && ball.Y is > 0f and < 2.5f)
                {
                    directHit  = true;
                    ball.Active = false;
                    break;
                }
            }

            // On direct hit OR ground impact — explode with AOE splash
            if (directHit || ball.Y <= 0f)
            {
                ball.Active = false;
                effects.Add(new HitEffect { X = ball.X, Y = ball.Y, Z = ball.Z, Who = "SPLASH", IsGolden = true });

                foreach (var enemy in _enemies)
                {
                    if (!enemy.Alive) continue;
                    float dx = ball.X - enemy.X, dz = ball.Z - enemy.Z;
                    float dist = MathF.Sqrt(dx * dx + dz * dz);
                    if (dist < GoldenSplashRadius)
                    {
                        // Damage falls off with distance — full damage at centre, 40% at edge
                        float falloff = 1f - (dist / GoldenSplashRadius) * 0.6f;
                        enemy.TakeGoldenHit(90f * falloff);
                        _score += enemy.Alive ? 50 : enemy.Points * 2;
                    }
                }
            }

            if (!ball.Active) _goldenBalls.RemoveAt(i);
        }

        // ── Update & check enemy snowballs ────────────────────────────────
        for (int i = _enemyBalls.Count - 1; i >= 0; i--)
        {
            var ball = _enemyBalls[i];
            ball.Update(dt);

            if (!ball.Active) { _enemyBalls.RemoveAt(i); continue; }

            float dx = ball.X - input.PlayerX, dz = ball.Z - input.PlayerZ;
            if (MathF.Sqrt(dx * dx + dz * dz) < PlayerHitRadius && ball.Y is > 0f and < PlayerHitHeight)
            {
                _playerHp -= 8f;
                ball.Active = false;
                effects.Add(new HitEffect { X = ball.X, Y = ball.Y, Z = ball.Z, Who = "PLAYER", IsPlayerDamage = true });
            }

            if (!ball.Active) _enemyBalls.RemoveAt(i);
        }

        // ── Wave management ───────────────────────────────────────────────
        _waveClearFlag = false;
        if (_enemies.All(e => !e.Alive))
        {
            _waveClearFlag  = true;
            _wave++;
            _score         += 300;
            _snowballCount  = 20;
            _goldenCount    = Math.Min(_goldenCount + 3, 10);  // bonus golden balls each wave
            _playerHp       = MathF.Min(_playerHp + 40f, 200f);
            _reloading      = false;
            _enemies        = CreateEnemies(_wave);
        }

        return new GameUpdate
        {
            Enemies        = _enemies.Select(e => e.ToDto()).ToList(),
            PlayerBalls    = _playerBalls.Select(b => b.ToDto()).ToList(),
            EnemyBalls     = _enemyBalls.Select(b => b.ToDto()).ToList(),
            GoldenBalls    = _goldenBalls.Select(b => b.ToDto()).ToList(),
            PlayerHp       = MathF.Max(0f, _playerHp),
            Score          = _score,
            SnowballCount  = _snowballCount,
            GoldenCount    = _goldenCount,
            Reloading      = _reloading,
            ReloadProgress = reloadProgress,
            Effects        = effects,
            GameOver       = _playerHp <= 0f,
            Wave           = _wave,
            WaveClear      = _waveClearFlag,
        };
    }

    // ── Street spawn positions (all outside buildings) ────────────────────────
    private static readonly (float X, float Z)[] StreetSpawns =
    [
        ( 5f,  2f), (-5f,  2f), ( 5f, -2f), (-5f, -2f),
        ( 0f, 10f), ( 0f,  0f),
        ( 3f,  6f), (-3f,  6f), ( 3f, -6f), (-3f, -6f),
        ( 6f,  0f), (-6f,  0f),
    ];

    // ── Enemy roster ─────────────────────────────────────────────────────────
    private List<Enemy> CreateEnemies(int wave)
    {
        float speedScale = 1f + (wave - 1) * 0.12f;
        float hpScale    = 1f + (wave - 1) * 0.20f;

        // Kyle is the PLAYER now — enemies are everyone else
        var list = new List<Enemy>
        {
            new(0, "Cartman",  5f,  2f, 200, MathF.Round(100 * hpScale), 0.75f * speedScale),
            new(1, "Stan",    -5f,  2f, 150, MathF.Round( 80 * hpScale), 1.00f * speedScale),
            new(2, "Kenny",    5f, -2f, 250, MathF.Round( 60 * hpScale), 1.30f * speedScale),
            new(3, "Butters", -5f, -2f, 100, MathF.Round( 70 * hpScale), 0.85f * speedScale),
        };

        var baseList = list.ToList();
        for (int w = 1; w < wave && list.Count < 9; w++)
        {
            var template  = baseList[_rng.Next(0, baseList.Count)];
            var spawn     = StreetSpawns[_rng.Next(StreetSpawns.Length)];
            string name   = template.Name.EndsWith("2") ? template.Name : template.Name + "2";
            list.Add(new Enemy(list.Count, name, spawn.X, spawn.Z,
                               template.Points, template.MaxHp * hpScale, template.SpeedMul));
        }

        return list;
    }
}
