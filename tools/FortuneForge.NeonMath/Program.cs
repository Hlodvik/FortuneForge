using FortuneForge.NeonMath;
using System.Text.Json;

if (args.Length > 0 && args[0] == "verify-native")
    return NativeBookVerification.Run(args.Skip(1).ToArray());
if (args.Length > 0 && args[0] == "audit-choice")
    return NativeChoiceAudit.Run(args.Skip(1).ToArray());

if (args.Length == 3 && args[0] == "enrich-car")
{
    var json = new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true };
    var inspector = new NativeCandidateSampler(20261208);
    using var enriched = new StreamWriter(args[2], append: false);
    foreach (var line in File.ReadLines(args[1]))
    {
        var candidate = JsonSerializer.Deserialize<BookCandidate>(line, json)
            ?? throw new InvalidOperationException("An input candidate was empty.");
        enriched.WriteLine(JsonSerializer.Serialize(inspector.EnrichCar(candidate), json));
    }
    return 0;
}

if (args.Length == 0 || args[0] != "sample")
{
    Console.Error.WriteLine("sample --out=<candidates.jsonl> [--base=40000] [--car=8000] [--disco=1500] " +
        "[--car-losses=24] [--seed=20261208] [--book=<one book>] [--dense=1200] [--structured=0]");
    return 2;
}

var options = args.Skip(1).Select(argument => argument.Split('=', 2))
    .ToDictionary(parts => parts[0], parts => parts.Length == 2 ? parts[1] : "true", StringComparer.Ordinal);
int Number(string name, int fallback) => options.TryGetValue(name, out var value) ? int.Parse(value) : fallback;
if (!options.TryGetValue("--out", out var destination)) throw new ArgumentException("--out is required.");
Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(destination))!);
var sampler = new NativeCandidateSampler(Number("--seed", 20261208));
using var writer = new StreamWriter(destination, append: false);
foreach (var key in BookKey.All.Where(key => !options.TryGetValue("--book", out var selected) || key.Name == selected))
{
    var count = key.IsCar ? Number("--car", 8000) : key.IsDisco ? Number("--disco", 1500) : Number("--base", 40000);
    var written = sampler.Sample(key, count, Number("--car-losses", 24), Number("--dense", 1200),
        Number("--structured", 0), writer);
    writer.Flush();
    Console.WriteLine($"{key.Name}: {written:N0} native candidates");
}
return 0;
