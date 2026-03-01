using System.Text.Json.Serialization;

namespace SouthParkSnowball.Game;

// ── Input sent from JavaScript each frame ──────────────────────────────────
public sealed class InputState
{
    [JsonPropertyName("dt")]  public float Dt            { get; set; }
    [JsonPropertyName("px")]  public float PlayerX       { get; set; }
    [JsonPropertyName("pz")]  public float PlayerZ       { get; set; }
    [JsonPropertyName("yaw")] public float PlayerYaw     { get; set; }
    [JsonPropertyName("sb")]  public bool  ThrewSnowball { get; set; }   // left-click
    [JsonPropertyName("gb")]  public bool  ThrewGolden   { get; set; }   // Q key
    [JsonPropertyName("rl")]  public bool  ReloadRequest { get; set; }   // R key
    [JsonPropertyName("tdx")] public float ThrowDirX     { get; set; }
    [JsonPropertyName("tdy")] public float ThrowDirY     { get; set; }
    [JsonPropertyName("tdz")] public float ThrowDirZ     { get; set; }
}

// ── Full update sent back to JavaScript each frame ─────────────────────────
public sealed class GameUpdate
{
    [JsonPropertyName("en")]   public List<EnemyDto>  Enemies       { get; set; } = new();
    [JsonPropertyName("pb")]   public List<BallDto>   PlayerBalls   { get; set; } = new();
    [JsonPropertyName("eb")]   public List<BallDto>   EnemyBalls    { get; set; } = new();
    [JsonPropertyName("yb")]   public List<BallDto>   GoldenBalls   { get; set; } = new();
    [JsonPropertyName("hp")]   public float           PlayerHp      { get; set; }
    [JsonPropertyName("sc")]   public int             Score         { get; set; }
    [JsonPropertyName("ammo")] public int             SnowballCount { get; set; }
    [JsonPropertyName("gc")]   public int             GoldenCount   { get; set; }
    [JsonPropertyName("rlg")]  public bool            Reloading     { get; set; }
    [JsonPropertyName("rlp")]  public float           ReloadProgress { get; set; } // 0–1
    [JsonPropertyName("fx")]   public List<HitEffect> Effects       { get; set; } = new();
    [JsonPropertyName("over")] public bool            GameOver      { get; set; }
    [JsonPropertyName("wave")] public int             Wave          { get; set; }
    [JsonPropertyName("wclr")] public bool            WaveClear     { get; set; }
}

// ── Lightweight DTOs ───────────────────────────────────────────────────────
public sealed class EnemyDto
{
    [JsonPropertyName("id")]    public int    Id       { get; set; }
    [JsonPropertyName("x")]     public float  X        { get; set; }
    [JsonPropertyName("z")]     public float  Z        { get; set; }
    [JsonPropertyName("rot")]   public float  Rot      { get; set; }
    [JsonPropertyName("alive")] public bool   Alive    { get; set; }
    [JsonPropertyName("hp")]    public float  Hp       { get; set; }
    [JsonPropertyName("maxhp")] public float  MaxHp    { get; set; }
    [JsonPropertyName("throw")] public bool   Throwing { get; set; }
    [JsonPropertyName("run")]   public bool   Running  { get; set; }
    [JsonPropertyName("stun")]  public bool   Stunned  { get; set; }
    [JsonPropertyName("name")]  public string Name     { get; set; } = "";
}

public sealed class BallDto
{
    [JsonPropertyName("id")] public int   Id { get; set; }
    [JsonPropertyName("x")]  public float X  { get; set; }
    [JsonPropertyName("y")]  public float Y  { get; set; }
    [JsonPropertyName("z")]  public float Z  { get; set; }
}

public sealed class HitEffect
{
    [JsonPropertyName("x")]     public float  X             { get; set; }
    [JsonPropertyName("y")]     public float  Y             { get; set; }
    [JsonPropertyName("z")]     public float  Z             { get; set; }
    [JsonPropertyName("who")]   public string Who           { get; set; } = "";
    [JsonPropertyName("dmg")]   public bool   IsPlayerDamage { get; set; }
    [JsonPropertyName("gold")]  public bool   IsGolden      { get; set; }
}
