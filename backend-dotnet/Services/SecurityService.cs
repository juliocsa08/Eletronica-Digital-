using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace EletronicaDigital.Api.Services;

public class SecurityService
{
    private readonly byte[] _masterKey;

    public SecurityService(IConfiguration configuration, IWebHostEnvironment env)
    {
        var secret = configuration["Lgpd:Secret"] ?? Environment.GetEnvironmentVariable("LGPD_SECRET");
        if (!string.IsNullOrWhiteSpace(secret))
        {
            _masterKey = SHA256.HashData(Encoding.UTF8.GetBytes(secret));
            return;
        }

        // Reaproveita ou gera chave persistente em .lgpd-key (nunca hardcoded)
        var keyFile = Path.Combine(env.ContentRootPath, ".lgpd-key");
        if (File.Exists(keyFile))
        {
            var hex = File.ReadAllText(keyFile).Trim();
            if (hex.Length == 64)
            {
                _masterKey = Convert.FromHexString(hex);
                return;
            }
        }

        _masterKey = RandomNumberGenerator.GetBytes(32);
        File.WriteAllText(keyFile, Convert.ToHexString(_masterKey).ToLowerInvariant());
    }

    public static string GenerateSessionToken() =>
        Convert.ToHexString(RandomNumberGenerator.GetBytes(32)).ToLowerInvariant();

    public static string GeneratePublicToken() =>
        Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();

    public static string HashPassword(string password)
    {
        var salt = RandomNumberGenerator.GetBytes(16);
        var hash = Rfc2898DeriveBytes.Pbkdf2(password, salt, 100_000, HashAlgorithmName.SHA256, 32);
        return $"pbkdf2:{Convert.ToHexString(salt).ToLowerInvariant()}:{Convert.ToHexString(hash).ToLowerInvariant()}";
    }

    public static bool VerifyPassword(string password, string? storedHash)
    {
        if (string.IsNullOrWhiteSpace(storedHash) || !storedHash.StartsWith("pbkdf2:"))
            return false;

        var parts = storedHash.Split(':');
        if (parts.Length != 3) return false;

        try
        {
            var salt = Convert.FromHexString(parts[1]);
            var expected = Convert.FromHexString(parts[2]);
            var derived = Rfc2898DeriveBytes.Pbkdf2(password, salt, 100_000, HashAlgorithmName.SHA256, expected.Length);
            return CryptographicOperations.FixedTimeEquals(expected, derived);
        }
        catch
        {
            return false;
        }
    }

    public static string NormalizeDigits(string? value) =>
        string.IsNullOrEmpty(value) ? "" : Regex.Replace(value, @"\D", "");

    public static string FormatCpf(string? cpf)
    {
        var d = NormalizeDigits(cpf);
        if (d.Length != 11) return cpf ?? "";
        return $"{d[..3]}.{d[3..6]}.{d[6..9]}-{d[9..11]}";
    }

    public static string MaskCpf(string? cpf)
    {
        var d = NormalizeDigits(cpf);
        if (d.Length == 0) return "";
        if (d.Length != 11) return "***";
        return $"***.{d[3..6]}.{d[6..9]}-**";
    }

    public string HashCpfForLookup(string? cpf)
    {
        var d = NormalizeDigits(cpf);
        if (d.Length == 0) return "";
        using var hmac = new HMACSHA256(_masterKey);
        var hash = hmac.ComputeHash(Encoding.UTF8.GetBytes(d));
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    public string EncryptSensitive(string? plainText)
    {
        var text = (plainText ?? "").Trim();
        if (text.Length == 0) return "";

        var nonce = RandomNumberGenerator.GetBytes(12);
        var plainBytes = Encoding.UTF8.GetBytes(text);
        var cipherBytes = new byte[plainBytes.Length];
        var tag = new byte[16];

        using var aes = new AesGcm(_masterKey, 16);
        aes.Encrypt(nonce, plainBytes, cipherBytes, tag);

        return $"{Convert.ToHexString(nonce).ToLowerInvariant()}:{Convert.ToHexString(tag).ToLowerInvariant()}:{Convert.ToHexString(cipherBytes).ToLowerInvariant()}";
    }

    public string DecryptSensitive(string? payload)
    {
        if (string.IsNullOrWhiteSpace(payload) || !payload.Contains(':'))
            return payload ?? "";

        var parts = payload.Split(':');
        if (parts.Length != 3) return "";

        try
        {
            var nonce = Convert.FromHexString(parts[0]);
            var tag = Convert.FromHexString(parts[1]);
            var cipherBytes = Convert.FromHexString(parts[2]);
            var plainBytes = new byte[cipherBytes.Length];

            using var aes = new AesGcm(_masterKey, 16);
            aes.Decrypt(nonce, cipherBytes, tag, plainBytes);
            return Encoding.UTF8.GetString(plainBytes);
        }
        catch
        {
            return "";
        }
    }
}
