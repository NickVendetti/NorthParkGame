namespace SouthParkSnowball.Game;

/// <summary>
/// A snowball in flight — updated every frame with simple projectile physics.
/// C# handles the physics so the JavaScript only needs to render the result.
/// </summary>
public sealed class Snowball
{
    private static int _nextId;

    public int   Id      { get; } = Interlocked.Increment(ref _nextId);
    public bool  Active  { get; set; } = true;
    public bool  IsEnemy { get; }

    // World position
    public float X { get; private set; }
    public float Y { get; private set; }
    public float Z { get; private set; }

    // Velocity (metres per second)
    private float _vx, _vy, _vz;

    private const float Gravity = -14f;   // m/s²  (exaggerated for fun)
    private float _life = 3.5f;            // auto-expire after 3.5 s

    public Snowball(float x, float y, float z,
                    float vx, float vy, float vz,
                    bool isEnemy)
    {
        X = x; Y = y; Z = z;
        _vx = vx; _vy = vy; _vz = vz;
        IsEnemy = isEnemy;
    }

    public void Update(float dt)
    {
        if (!Active) return;

        _vy += Gravity * dt;   // apply gravity

        X += _vx * dt;
        Y += _vy * dt;
        Z += _vz * dt;

        _life -= dt;

        // Deactivate when it hits the ground or expires
        if (Y <= 0f || _life <= 0f)
            Active = false;
    }

    public BallDto ToDto() => new() { Id = Id, X = X, Y = Y, Z = Z };
}
