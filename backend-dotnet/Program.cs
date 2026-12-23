using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using EletronicaDigital.Api.Database;
using EletronicaDigital.Api.Services;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.FileProviders;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<SqlConnectionFactory>();
builder.Services.AddSingleton<SecurityService>();

var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>() ?? [];
builder.Services.AddCors(opt =>
{
    opt.AddDefaultPolicy(p =>
    {
        if (builder.Environment.IsDevelopment())
        {
            p.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod();
        }
        else if (allowedOrigins.Length > 0)
        {
            p.WithOrigins(allowedOrigins).AllowAnyHeader().AllowAnyMethod();
        }
    });
});

builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    // Necessário atrás de proxy reverso / nuvem (Caddy, Nginx, Cloudflare, Azure, Railway)
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
});

builder.Services.AddHsts(options =>
{
    options.MaxAge = TimeSpan.FromDays(365);
    options.IncludeSubDomains = true;
});

var app = builder.Build();

app.UseForwardedHeaders();

if (!app.Environment.IsDevelopment())
{
    app.UseHsts();
    if (builder.Configuration.GetValue("Https:Redirect", true))
    {
        app.UseHttpsRedirection();
    }
}

app.Use(async (ctx, next) =>
{
    ctx.Response.Headers["X-Content-Type-Options"] = "nosniff";
    ctx.Response.Headers["X-Frame-Options"] = "DENY";
    ctx.Response.Headers["Referrer-Policy"] = "strict-origin-when-cross-origin";
    ctx.Response.Headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    await next();
});

app.UseCors();

// Inicializa tabelas/índices/seed no SQL Server ao subir
using (var scope = app.Services.CreateScope())
{
    var factory = scope.ServiceProvider.GetRequiredService<SqlConnectionFactory>();
    var logger = scope.ServiceProvider.GetRequiredService<ILogger<Program>>();
    try
    {
        await DbInitializer.InitializeAsync(factory, logger);
        logger.LogInformation("SQL Server EletronicaDigitalOS pronto e sincronizado.");
    }
    catch (Exception ex)
    {
        logger.LogError(ex, "Falha ao conectar/inicializar o SQL Server. Verifique appsettings.json e se o serviço do SQL Server está ativo.");
    }
}

// ==================== HELPERS ====================

static object? ConvertVal(object val) => val switch
{
    DBNull => null,
    DateTime dt => dt.ToString("yyyy-MM-dd HH:mm:ss", CultureInfo.InvariantCulture),
    _ => val
};

static Dictionary<string, object?> ReadRow(SqlDataReader r)
{
    var dict = new Dictionary<string, object?>(r.FieldCount);
    for (var i = 0; i < r.FieldCount; i++)
        dict[r.GetName(i)] = ConvertVal(r.GetValue(i));
    return dict;
}

static async Task<List<Dictionary<string, object?>>> ReadAllAsync(SqlCommand cmd)
{
    var list = new List<Dictionary<string, object?>>();
    await using var r = await cmd.ExecuteReaderAsync();
    while (await r.ReadAsync()) list.Add(ReadRow(r));
    return list;
}

static async Task<Dictionary<string, object?>?> ReadOneAsync(SqlCommand cmd)
{
    await using var r = await cmd.ExecuteReaderAsync();
    return await r.ReadAsync() ? ReadRow(r) : null;
}

static string GetStr(JsonElement el, string prop, string fallback = "") =>
    el.ValueKind == JsonValueKind.Object && el.TryGetProperty(prop, out var v) && v.ValueKind != JsonValueKind.Null
        ? (v.ValueKind == JsonValueKind.String ? v.GetString() ?? fallback : v.ToString())
        : fallback;

static bool? GetBool(JsonElement el, string prop)
{
    if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(prop, out var v)) return null;
    return v.ValueKind switch
    {
        JsonValueKind.True => true,
        JsonValueKind.False => false,
        _ => null
    };
}

static decimal GetDec(JsonElement el, string prop, decimal fallback = 0m)
{
    if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(prop, out var v)) return fallback;
    if (v.ValueKind == JsonValueKind.Number && v.TryGetDecimal(out var d)) return d;
    if (v.ValueKind == JsonValueKind.String && decimal.TryParse(v.GetString(), NumberStyles.Any, CultureInfo.InvariantCulture, out var ds)) return ds;
    return fallback;
}

static int? GetInt(JsonElement el, string prop)
{
    if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(prop, out var v)) return null;
    if (v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var i)) return i;
    if (v.ValueKind == JsonValueKind.String && int.TryParse(v.GetString(), out var si)) return si;
    return null;
}

static bool HasProp(JsonElement el, string prop) =>
    el.ValueKind == JsonValueKind.Object && el.TryGetProperty(prop, out _);

static decimal DictDec(Dictionary<string, object?> row, string key) =>
    row.TryGetValue(key, out var v) && v != null ? Convert.ToDecimal(v, CultureInfo.InvariantCulture) : 0m;

static bool DictBool(Dictionary<string, object?> row, string key) =>
    row.TryGetValue(key, out var v) && v != null && Convert.ToBoolean(v, CultureInfo.InvariantCulture);

static string DictStr(Dictionary<string, object?> row, string key) =>
    row.TryGetValue(key, out var v) && v != null ? Convert.ToString(v, CultureInfo.InvariantCulture) ?? "" : "";

static AuthenticatedUser SanitizeUser(Dictionary<string, object?> row)
{
    var role = DictStr(row, "role");
    var permsJson = DictStr(row, "permissions_json");
    return new AuthenticatedUser(
        Convert.ToInt32(row["id"]),
        DictStr(row, "name"),
        DictStr(row, "username"),
        DictStr(row, "email"),
        role,
        PermissionService.GetRoleLabel(role),
        PermissionService.ParsePermissions(role, permsJson),
        DictBool(row, "active"),
        DictStr(row, "created_at")
    );
}

static Dictionary<string, object?> FormatCustomer(Dictionary<string, object?> row, SecurityService sec, bool canViewFullCpf)
{
    var anonymized = DictBool(row, "anonymized");
    var plainCpf = anonymized ? "" : sec.DecryptSensitive(DictStr(row, "cpf_encrypted"));
    var formattedCpf = anonymized ? "ANONIMIZADO" : SecurityService.FormatCpf(plainCpf);
    var maskedCpf = anonymized ? "ANONIMIZADO" : SecurityService.MaskCpf(plainCpf);

    return new Dictionary<string, object?>
    {
        ["id"] = row["id"],
        ["name"] = DictStr(row, "name"),
        ["phone"] = DictStr(row, "phone"),
        ["cpf"] = canViewFullCpf ? formattedCpf : maskedCpf,
        ["cpf_masked"] = maskedCpf,
        ["cpf_is_masked"] = !canViewFullCpf && !anonymized && !string.IsNullOrEmpty(plainCpf),
        ["address"] = DictStr(row, "address"),
        ["email"] = DictStr(row, "email"),
        ["lgpd_consent"] = DictBool(row, "lgpd_consent"),
        ["lgpd_consent_at"] = row.GetValueOrDefault("lgpd_consent_at"),
        ["anonymized"] = anonymized,
        ["notes"] = DictStr(row, "notes"),
        ["created_at"] = row.GetValueOrDefault("created_at"),
        ["updated_at"] = row.GetValueOrDefault("updated_at"),
    };
}

static async Task LogAuditAsync(SqlConnection conn, AuthenticatedUser? user, string eventType, string targetType, object targetId, string details = "")
{
    const string sql = """
        INSERT INTO dbo.audit_logs (user_id, user_name, event_type, target_type, target_id, details)
        VALUES (@uid, @uname, @evt, @tt, @tid, @det)
        """;
    await using var cmd = new SqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("@uid", (object?)user?.id ?? DBNull.Value);
    cmd.Parameters.AddWithValue("@uname", user?.name ?? "Sistema");
    cmd.Parameters.AddWithValue("@evt", eventType);
    cmd.Parameters.AddWithValue("@tt", targetType);
    cmd.Parameters.AddWithValue("@tid", targetId?.ToString() ?? "");
    cmd.Parameters.AddWithValue("@det", details);
    await cmd.ExecuteNonQueryAsync();
}

static async Task<string> GenerateNextOsNumberAsync(SqlConnection conn, SqlTransaction? tx = null)
{
    var prefix = $"OS-{DateTime.Now.Year}-";
    await using var cmd = new SqlCommand(
        "SELECT TOP 1 os_number FROM dbo.service_orders WHERE os_number LIKE @p ORDER BY id DESC", conn, tx);
    cmd.Parameters.AddWithValue("@p", $"{prefix}%");
    var last = await cmd.ExecuteScalarAsync() as string;
    if (string.IsNullOrEmpty(last)) return $"{prefix}0001";
    var parts = last.Split('-');
    var seq = parts.Length >= 3 && int.TryParse(parts[2], out var n) ? n : 0;
    return $"{prefix}{(seq + 1):D4}";
}

static async Task<decimal> GetPaidSumAsync(SqlConnection conn, int orderId, SqlTransaction? tx = null)
{
    await using var cmd = new SqlCommand(
        "SELECT COALESCE(SUM(amount), 0) FROM dbo.payments WHERE service_order_id = @id", conn, tx);
    cmd.Parameters.AddWithValue("@id", orderId);
    var res = await cmd.ExecuteScalarAsync();
    return res == null || res == DBNull.Value ? 0m : Convert.ToDecimal(res, CultureInfo.InvariantCulture);
}

static async Task<(AuthenticatedUser? user, string token, IResult? error)> RequireAuthAsync(
    HttpContext ctx, SqlConnection conn, string? requiredPermission = null)
{
    var header = ctx.Request.Headers.Authorization.ToString();
    var token = header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? header[7..].Trim() : "";
    if (string.IsNullOrEmpty(token))
        return (null, "", Results.Json(new { error = "Sessão não autenticada. Faça login." }, statusCode: 401));

    const string sql = """
        SELECT s.expires_at, u.*
        FROM dbo.sessions s
        JOIN dbo.users u ON u.id = s.user_id
        WHERE s.token = @tok
        """;
    await using var cmd = new SqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("@tok", token);
    var row = await ReadOneAsync(cmd);
    if (row == null)
        return (null, "", Results.Json(new { error = "Sessão inválida ou expirada." }, statusCode: 401));

    if (DateTime.TryParse(DictStr(row, "expires_at"), out var exp) && exp < DateTime.Now)
    {
        await using var del = new SqlCommand("DELETE FROM dbo.sessions WHERE token = @tok", conn);
        del.Parameters.AddWithValue("@tok", token);
        await del.ExecuteNonQueryAsync();
        return (null, "", Results.Json(new { error = "Sessão expirada. Faça login novamente." }, statusCode: 401));
    }

    if (!DictBool(row, "active"))
        return (null, "", Results.Json(new { error = "Usuário desativado pelo administrador." }, statusCode: 403));

    var user = SanitizeUser(row);
    if (requiredPermission != null && !PermissionService.HasPermission(user, requiredPermission))
        return (null, "", Results.Json(new { error = "Você não tem permissão para realizar esta operação." }, statusCode: 403));

    return (user, token, null);
}

// ==================== PUBLIC TRACKING (WHATSAPP LINK) ====================

app.MapGet("/api/public/tracking/{token}", async (string token, SqlConnectionFactory factory) =>
{
    token = (token ?? "").Trim();
    if (!Regex.IsMatch(token, "^[a-fA-F0-9]{16,64}$"))
        return Results.BadRequest(new { error = "Link de acompanhamento inválido." });

    await using var conn = await factory.OpenAsync();
    const string sql = """
        SELECT so.id, so.os_number, so.status, so.defect_description, so.technical_diagnosis,
               so.service_to_perform, so.required_parts, so.service_value, so.parts_value,
               so.total_value, so.entry_date, so.delivery_forecast, so.updated_at,
               c.name AS customer_name, c.anonymized AS customer_anonymized,
               d.type AS device_type, d.brand AS device_brand, d.model AS device_model,
               d.accessories, d.physical_condition
        FROM dbo.service_orders so
        JOIN dbo.customers c ON c.id = so.customer_id
        JOIN dbo.devices d ON d.id = so.device_id
        WHERE so.public_token = @tok
        """;
    await using var cmd = new SqlCommand(sql, conn);
    cmd.Parameters.AddWithValue("@tok", token);
    var row = await ReadOneAsync(cmd);
    if (row == null)
        return Results.NotFound(new { error = "Ordem de Serviço não encontrada para este link." });

    var orderId = Convert.ToInt32(row["id"]);
    var paidAmount = await GetPaidSumAsync(conn, orderId);
    var totalValue = DictDec(row, "total_value");

    await using var tlCmd = new SqlCommand("""
        SELECT id, action, field_name, old_value, new_value, created_at
        FROM dbo.os_history
        WHERE service_order_id = @id AND field_name IN (N'status', N'technical_diagnosis')
        ORDER BY created_at DESC, id DESC
        """, conn);
    tlCmd.Parameters.AddWithValue("@id", orderId);
    var timeline = await ReadAllAsync(tlCmd);

    await using var stCmd = new SqlCommand("""
        SELECT company_name, company_phone, company_address, company_email,
               logo_data_url, warranty_terms, default_payment_conditions
        FROM dbo.settings WHERE id = 1
        """, conn);
    var company = await ReadOneAsync(stCmd) ?? new Dictionary<string, object?> { ["company_name"] = "Eletrônica Digital" };

    var firstName = DictBool(row, "customer_anonymized")
        ? "Cliente"
        : DictStr(row, "customer_name").Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault() ?? "Cliente";

    return Results.Ok(new
    {
        company,
        order = new
        {
            os_number = DictStr(row, "os_number"),
            status = DictStr(row, "status"),
            customer_first_name = firstName,
            entry_date = DictStr(row, "entry_date"),
            delivery_forecast = DictStr(row, "delivery_forecast"),
            updated_at = DictStr(row, "updated_at"),
            device = new
            {
                type = DictStr(row, "device_type"),
                brand = DictStr(row, "device_brand"),
                model = DictStr(row, "device_model"),
                accessories = DictStr(row, "accessories"),
                physical_condition = DictStr(row, "physical_condition")
            },
            defect_description = DictStr(row, "defect_description"),
            technical_diagnosis = DictStr(row, "technical_diagnosis"),
            service_to_perform = DictStr(row, "service_to_perform"),
            required_parts = DictStr(row, "required_parts"),
            service_value = DictDec(row, "service_value"),
            parts_value = DictDec(row, "parts_value"),
            total_value = totalValue,
            paid_amount = paidAmount,
            pending_amount = Math.Max(0m, totalValue - paidAmount),
            timeline
        }
    });
});

// ==================== AUTH ====================

app.MapPost("/api/auth/login", async (JsonElement body, SqlConnectionFactory factory) =>
{
    var username = GetStr(body, "username").Trim();
    var password = GetStr(body, "password");
    if (string.IsNullOrEmpty(username) || string.IsNullOrEmpty(password))
        return Results.BadRequest(new { error = "Informe usuário e senha." });

    await using var conn = await factory.OpenAsync();
    await using var cmd = new SqlCommand("SELECT * FROM dbo.users WHERE LOWER(username) = LOWER(@u)", conn);
    cmd.Parameters.AddWithValue("@u", username);
    var userRow = await ReadOneAsync(cmd);
    if (userRow == null || !SecurityService.VerifyPassword(password, DictStr(userRow, "password_hash")))
        return Results.Json(new { error = "Usuário ou senha inválidos." }, statusCode: 401);

    if (!DictBool(userRow, "active"))
        return Results.Json(new { error = "Esta conta está desativada." }, statusCode: 403);

    var token = SecurityService.GenerateSessionToken();
    await using var ins = new SqlCommand(
        "INSERT INTO dbo.sessions (token, user_id, expires_at) VALUES (@tok, @uid, @exp)", conn);
    ins.Parameters.AddWithValue("@tok", token);
    ins.Parameters.AddWithValue("@uid", Convert.ToInt32(userRow["id"]));
    ins.Parameters.AddWithValue("@exp", DateTime.Now.AddDays(7));
    await ins.ExecuteNonQueryAsync();

    var sanitized = SanitizeUser(userRow);
    await LogAuditAsync(conn, sanitized, "LOGIN", "user", sanitized.id, $"Login realizado por {sanitized.username}");
    return Results.Ok(new { token, user = sanitized });
});

app.MapPost("/api/auth/logout", async (HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, token, err) = await RequireAuthAsync(ctx, conn);
    if (err != null) return err;

    await using var del = new SqlCommand("DELETE FROM dbo.sessions WHERE token = @tok", conn);
    del.Parameters.AddWithValue("@tok", token);
    await del.ExecuteNonQueryAsync();
    await LogAuditAsync(conn, user, "LOGOUT", "user", user!.id, "Logout realizado");
    return Results.Ok(new { ok = true });
});

app.MapGet("/api/auth/me", async (HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn);
    return err ?? Results.Ok(new { user });
});

// ==================== DASHBOARD ====================

app.MapGet("/api/dashboard", async (HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (_, _, err) = await RequireAuthAsync(ctx, conn);
    if (err != null) return err;

    await using var cmd = new SqlCommand("""
        SELECT so.*, c.name AS customer_name, c.phone AS customer_phone,
               d.type AS device_type, d.brand AS device_brand, d.model AS device_model,
               COALESCE((SELECT SUM(p.amount) FROM dbo.payments p WHERE p.service_order_id = so.id), 0) AS paid_amount
        FROM dbo.service_orders so
        JOIN dbo.customers c ON c.id = so.customer_id
        JOIN dbo.devices d ON d.id = so.device_id
        ORDER BY so.created_at DESC, so.id DESC
        """, conn);
    var orders = await ReadAllAsync(cmd);

    var openStatuses = new HashSet<string> { "Recebido", "Em análise", "Aguardando aprovação", "Aguardando peças", "Em manutenção" };
    var inProgressStatuses = new HashSet<string> { "Em análise", "Aguardando peças", "Em manutenção" };
    var completedStatuses = new HashSet<string> { "Concluído", "Pronto para retirada" };

    var statusCounts = PermissionService.OsStatuses.ToDictionary(s => s, _ => 0);
    int abertas = 0, emAndamento = 0, aguardando = 0, concluidas = 0, entregues = 0, canceladas = 0;
    decimal faturamento = 0m;

    foreach (var o in orders)
    {
        var st = DictStr(o, "status");
        statusCounts[st] = statusCounts.GetValueOrDefault(st) + 1;
        if (openStatuses.Contains(st)) abertas++;
        if (inProgressStatuses.Contains(st)) emAndamento++;
        if (st == "Aguardando aprovação") aguardando++;
        if (completedStatuses.Contains(st)) concluidas++;
        if (st == "Entregue") entregues++;
        if (st == "Cancelado") canceladas++;
        else faturamento += DictDec(o, "total_value");
    }

    await using var recCmd = new SqlCommand("SELECT COALESCE(SUM(amount), 0) FROM dbo.payments", conn);
    var totalRecebido = Convert.ToDecimal(await recCmd.ExecuteScalarAsync(), CultureInfo.InvariantCulture);

    return Results.Ok(new
    {
        indicators = new
        {
            total = orders.Count,
            abertas,
            em_andamento = emAndamento,
            aguardando_aprovacao = aguardando,
            concluidas,
            entregues,
            canceladas,
            faturamento_total = faturamento,
            total_recebido = totalRecebido
        },
        statusCounts,
        recentOrders = orders.Take(8).ToList()
    });
});

// ==================== TECHNICIANS ====================

app.MapGet("/api/technicians", async (HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (_, _, err) = await RequireAuthAsync(ctx, conn);
    if (err != null) return err;

    await using var cmd = new SqlCommand(
        "SELECT id, name, username, role FROM dbo.users WHERE active = 1 ORDER BY name ASC", conn);
    return Results.Ok(await ReadAllAsync(cmd));
});

// ==================== ORDERS ====================

app.MapGet("/api/orders/next-number", async (HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (_, _, err) = await RequireAuthAsync(ctx, conn);
    if (err != null) return err;
    return Results.Ok(new { os_number = await GenerateNextOsNumberAsync(conn) });
});

app.MapGet("/api/orders", async (HttpContext ctx, SqlConnectionFactory factory, SecurityService sec) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn);
    if (err != null) return err;

    var q = ctx.Request.Query["q"].ToString().Trim();
    var status = ctx.Request.Query["status"].ToString().Trim();
    var canViewCpf = PermissionService.HasPermission(user!, "can_view_full_cpf");

    await using var cmd = new SqlCommand("""
        SELECT so.*,
               c.name AS customer_name, c.phone AS customer_phone, c.cpf_encrypted, c.cpf_hash, c.anonymized AS customer_anonymized,
               d.type AS device_type, d.brand AS device_brand, d.model AS device_model, d.serial_number,
               COALESCE((SELECT SUM(p.amount) FROM dbo.payments p WHERE p.service_order_id = so.id), 0) AS paid_amount
        FROM dbo.service_orders so
        JOIN dbo.customers c ON c.id = so.customer_id
        JOIN dbo.devices d ON d.id = so.device_id
        ORDER BY so.id DESC
        """, conn);
    var rows = await ReadAllAsync(cmd);

    var qLower = q.ToLowerInvariant();
    var qDigits = SecurityService.NormalizeDigits(q);
    var qCpfHash = qDigits.Length == 11 ? sec.HashCpfForLookup(qDigits) : "";

    var filtered = new List<Dictionary<string, object?>>();
    foreach (var r in rows)
    {
        if (!string.IsNullOrEmpty(status) && status != "Todos" && DictStr(r, "status") != status) continue;
        var plainCpf = DictBool(r, "customer_anonymized") ? "" : sec.DecryptSensitive(DictStr(r, "cpf_encrypted"));
        if (!string.IsNullOrEmpty(q))
        {
            var match = DictStr(r, "os_number").ToLowerInvariant().Contains(qLower)
                || DictStr(r, "customer_name").ToLowerInvariant().Contains(qLower)
                || DictStr(r, "device_brand").ToLowerInvariant().Contains(qLower)
                || DictStr(r, "device_model").ToLowerInvariant().Contains(qLower)
                || DictStr(r, "device_type").ToLowerInvariant().Contains(qLower)
                || (!string.IsNullOrEmpty(qDigits) && SecurityService.NormalizeDigits(DictStr(r, "customer_phone")).Contains(qDigits))
                || (!string.IsNullOrEmpty(qDigits) && SecurityService.NormalizeDigits(plainCpf).Contains(qDigits))
                || (!string.IsNullOrEmpty(qCpfHash) && DictStr(r, "cpf_hash") == qCpfHash);
            if (!match) continue;
        }

        var anonymized = DictBool(r, "customer_anonymized");
        var paid = DictDec(r, "paid_amount");
        var total = DictDec(r, "total_value");
        r["customer_cpf"] = anonymized ? "ANONIMIZADO" : (canViewCpf ? SecurityService.FormatCpf(plainCpf) : SecurityService.MaskCpf(plainCpf));
        r["customer_cpf_masked"] = anonymized ? "ANONIMIZADO" : SecurityService.MaskCpf(plainCpf);
        r["paid_amount"] = paid;
        r["pending_amount"] = Math.Max(0m, total - paid);
        filtered.Add(r);
    }
    return Results.Ok(filtered);
});

app.MapGet("/api/orders/{id:int}", async (int id, HttpContext ctx, SqlConnectionFactory factory, SecurityService sec) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn);
    if (err != null) return err;

    await using var cmd = new SqlCommand("""
        SELECT so.*, d.type AS device_type, d.brand AS device_brand, d.model AS device_model,
               d.serial_number, d.accessories, d.physical_condition
        FROM dbo.service_orders so
        JOIN dbo.devices d ON d.id = so.device_id
        WHERE so.id = @id
        """, conn);
    cmd.Parameters.AddWithValue("@id", id);
    var row = await ReadOneAsync(cmd);
    if (row == null) return Results.NotFound(new { error = "Ordem de Serviço não encontrada." });

    var publicToken = DictStr(row, "public_token");
    if (string.IsNullOrEmpty(publicToken))
    {
        publicToken = SecurityService.GeneratePublicToken();
        await using var upd = new SqlCommand("UPDATE dbo.service_orders SET public_token = @tok WHERE id = @id", conn);
        upd.Parameters.AddWithValue("@tok", publicToken);
        upd.Parameters.AddWithValue("@id", id);
        await upd.ExecuteNonQueryAsync();
    }

    await using var cCmd = new SqlCommand("SELECT * FROM dbo.customers WHERE id = @id", conn);
    cCmd.Parameters.AddWithValue("@id", Convert.ToInt32(row["customer_id"]));
    var customerRow = await ReadOneAsync(cCmd);
    var customer = customerRow != null
        ? FormatCustomer(customerRow, sec, PermissionService.HasPermission(user!, "can_view_full_cpf"))
        : null;

    await using var pCmd = new SqlCommand("SELECT * FROM dbo.payments WHERE service_order_id = @id ORDER BY payment_date DESC, id DESC", conn);
    pCmd.Parameters.AddWithValue("@id", id);
    var payments = await ReadAllAsync(pCmd);
    var paidAmount = payments.Sum(p => DictDec(p, "amount"));

    await using var hCmd = new SqlCommand("SELECT * FROM dbo.os_history WHERE service_order_id = @id ORDER BY created_at DESC, id DESC", conn);
    hCmd.Parameters.AddWithValue("@id", id);
    var history = await ReadAllAsync(hCmd);

    await using var dCmd = new SqlCommand("SELECT * FROM dbo.diagnostics WHERE service_order_id = @id ORDER BY created_at DESC, id DESC", conn);
    dCmd.Parameters.AddWithValue("@id", id);
    var diagnostics = await ReadAllAsync(dCmd);

    row["public_token"] = publicToken;
    row["customer"] = customer;
    row["device"] = new
    {
        id = row["device_id"],
        type = DictStr(row, "device_type"),
        brand = DictStr(row, "device_brand"),
        model = DictStr(row, "device_model"),
        serial_number = DictStr(row, "serial_number"),
        accessories = DictStr(row, "accessories"),
        physical_condition = DictStr(row, "physical_condition")
    };
    row["payments"] = payments;
    row["paid_amount"] = paidAmount;
    row["pending_amount"] = Math.Max(0m, DictDec(row, "total_value") - paidAmount);
    row["history"] = history;
    row["diagnostics"] = diagnostics;

    return Results.Ok(row);
});

app.MapPost("/api/orders", async (JsonElement body, HttpContext ctx, SqlConnectionFactory factory, SecurityService sec) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_create_os");
    if (err != null) return err;

    var customer = body.TryGetProperty("customer", out var cEl) ? cEl : default;
    var device = body.TryGetProperty("device", out var dEl) ? dEl : default;
    var service = body.TryGetProperty("service", out var sEl) ? sEl : default;
    var admin = body.TryGetProperty("admin", out var aEl) ? aEl : default;

    var cName = GetStr(customer, "name").Trim();
    var cPhone = GetStr(customer, "phone").Trim();
    if (string.IsNullOrEmpty(cName) || string.IsNullOrEmpty(cPhone))
        return Results.BadRequest(new { error = "Nome completo e telefone do cliente são obrigatórios." });

    var dType = GetStr(device, "type").Trim();
    var dBrand = GetStr(device, "brand").Trim();
    var dModel = GetStr(device, "model").Trim();
    if (string.IsNullOrEmpty(dType) || string.IsNullOrEmpty(dBrand) || string.IsNullOrEmpty(dModel))
        return Results.BadRequest(new { error = "Tipo, marca e modelo do aparelho são obrigatórios." });

    var defect = GetStr(service, "defect_description").Trim();
    if (string.IsNullOrEmpty(defect))
        return Results.BadRequest(new { error = "A descrição do defeito apresentado é obrigatória." });

    var reqStatus = GetStr(admin, "status");
    var status = PermissionService.OsStatuses.Contains(reqStatus) ? reqStatus : "Recebido";
    var serviceVal = GetDec(service, "service_value");
    var partsVal = GetDec(service, "parts_value");
    var totalVal = HasProp(service, "total_value") && GetStr(service, "total_value") != ""
        ? GetDec(service, "total_value")
        : serviceVal + partsVal;

    await using var tx = (SqlTransaction)await conn.BeginTransactionAsync();
    try
    {
        var customerId = GetInt(customer, "id");
        var cpfDigits = SecurityService.NormalizeDigits(GetStr(customer, "cpf"));
        var cpfHash = string.IsNullOrEmpty(cpfDigits) ? "" : sec.HashCpfForLookup(cpfDigits);

        if (!customerId.HasValue && !string.IsNullOrEmpty(cpfHash))
        {
            await using var findCpf = new SqlCommand(
                "SELECT TOP 1 id FROM dbo.customers WHERE cpf_hash = @h AND anonymized = 0", conn, tx);
            findCpf.Parameters.AddWithValue("@h", cpfHash);
            var existingId = await findCpf.ExecuteScalarAsync();
            if (existingId != null && existingId != DBNull.Value) customerId = Convert.ToInt32(existingId);
        }

        if (customerId.HasValue)
        {
            await using var updC = new SqlCommand("""
                UPDATE dbo.customers
                SET name = @n, phone = @p, address = @a, email = @e, updated_at = SYSDATETIME()
                WHERE id = @id
                """, conn, tx);
            updC.Parameters.AddWithValue("@n", cName);
            updC.Parameters.AddWithValue("@p", cPhone);
            updC.Parameters.AddWithValue("@a", GetStr(customer, "address").Trim());
            updC.Parameters.AddWithValue("@e", GetStr(customer, "email").Trim());
            updC.Parameters.AddWithValue("@id", customerId.Value);
            await updC.ExecuteNonQueryAsync();

            if (!string.IsNullOrEmpty(cpfDigits))
            {
                await using var updCpf = new SqlCommand(
                    "UPDATE dbo.customers SET cpf_encrypted = @enc, cpf_hash = @h WHERE id = @id", conn, tx);
                updCpf.Parameters.AddWithValue("@enc", sec.EncryptSensitive(SecurityService.FormatCpf(cpfDigits)));
                updCpf.Parameters.AddWithValue("@h", cpfHash);
                updCpf.Parameters.AddWithValue("@id", customerId.Value);
                await updCpf.ExecuteNonQueryAsync();
            }
        }
        else
        {
            await using var insC = new SqlCommand("""
                INSERT INTO dbo.customers (name, phone, cpf_encrypted, cpf_hash, address, email, lgpd_consent)
                OUTPUT INSERTED.id
                VALUES (@n, @p, @enc, @h, @a, @e, @lgpd)
                """, conn, tx);
            insC.Parameters.AddWithValue("@n", cName);
            insC.Parameters.AddWithValue("@p", cPhone);
            insC.Parameters.AddWithValue("@enc", string.IsNullOrEmpty(cpfDigits) ? "" : sec.EncryptSensitive(SecurityService.FormatCpf(cpfDigits)));
            insC.Parameters.AddWithValue("@h", cpfHash);
            insC.Parameters.AddWithValue("@a", GetStr(customer, "address").Trim());
            insC.Parameters.AddWithValue("@e", GetStr(customer, "email").Trim());
            insC.Parameters.AddWithValue("@lgpd", GetBool(customer, "lgpd_consent") == false ? false : true);
            customerId = Convert.ToInt32(await insC.ExecuteScalarAsync());
        }

        await using var insD = new SqlCommand("""
            INSERT INTO dbo.devices (customer_id, type, brand, model, serial_number, accessories, physical_condition)
            OUTPUT INSERTED.id
            VALUES (@cid, @t, @b, @m, @sn, @acc, @cond)
            """, conn, tx);
        insD.Parameters.AddWithValue("@cid", customerId.Value);
        insD.Parameters.AddWithValue("@t", dType);
        insD.Parameters.AddWithValue("@b", dBrand);
        insD.Parameters.AddWithValue("@m", dModel);
        insD.Parameters.AddWithValue("@sn", GetStr(device, "serial_number").Trim());
        insD.Parameters.AddWithValue("@acc", GetStr(device, "accessories").Trim());
        insD.Parameters.AddWithValue("@cond", GetStr(device, "physical_condition").Trim());
        var deviceId = Convert.ToInt32(await insD.ExecuteScalarAsync());

        var osNumber = await GenerateNextOsNumberAsync(conn, tx);
        var publicToken = SecurityService.GeneratePublicToken();
        var entryDate = GetStr(admin, "entry_date", DateTime.Now.ToString("yyyy-MM-ddTHH:mm"));
        var techId = GetInt(admin, "technician_id");
        var techName = GetStr(admin, "technician_name").Trim();

        if (techId.HasValue && string.IsNullOrEmpty(techName))
        {
            await using var tCmd = new SqlCommand("SELECT name FROM dbo.users WHERE id = @id", conn, tx);
            tCmd.Parameters.AddWithValue("@id", techId.Value);
            techName = await tCmd.ExecuteScalarAsync() as string ?? "";
        }

        var diagnosis = GetStr(service, "technical_diagnosis").Trim();
        var servicePlan = GetStr(service, "service_to_perform").Trim();
        var reqParts = GetStr(service, "required_parts").Trim();

        await using var insO = new SqlCommand("""
            INSERT INTO dbo.service_orders (
                os_number, customer_id, device_id, defect_description, technical_diagnosis,
                service_to_perform, required_parts, service_value, parts_value, total_value,
                additional_notes, entry_date, delivery_forecast, technician_id, technician_name,
                status, public_token, created_by
            ) OUTPUT INSERTED.id VALUES (
                @osn, @cid, @did, @def, @diag, @srv, @parts, @sv, @pv, @tv,
                @notes, @ed, @df, @tid, @tname, @st, @tok, @cb
            )
            """, conn, tx);
        insO.Parameters.AddWithValue("@osn", osNumber);
        insO.Parameters.AddWithValue("@cid", customerId.Value);
        insO.Parameters.AddWithValue("@did", deviceId);
        insO.Parameters.AddWithValue("@def", defect);
        insO.Parameters.AddWithValue("@diag", diagnosis);
        insO.Parameters.AddWithValue("@srv", servicePlan);
        insO.Parameters.AddWithValue("@parts", reqParts);
        insO.Parameters.AddWithValue("@sv", serviceVal);
        insO.Parameters.AddWithValue("@pv", partsVal);
        insO.Parameters.AddWithValue("@tv", totalVal);
        insO.Parameters.AddWithValue("@notes", GetStr(service, "additional_notes").Trim());
        insO.Parameters.AddWithValue("@ed", entryDate);
        insO.Parameters.AddWithValue("@df", GetStr(admin, "delivery_forecast"));
        insO.Parameters.AddWithValue("@tid", (object?)techId ?? DBNull.Value);
        insO.Parameters.AddWithValue("@tname", techName);
        insO.Parameters.AddWithValue("@st", status);
        insO.Parameters.AddWithValue("@tok", publicToken);
        insO.Parameters.AddWithValue("@cb", user!.id);
        var orderId = Convert.ToInt32(await insO.ExecuteScalarAsync());

        if (!string.IsNullOrEmpty(diagnosis))
        {
            await using var insDiag = new SqlCommand("""
                INSERT INTO dbo.diagnostics (service_order_id, technician_id, technician_name, diagnosis_text, service_plan, required_parts)
                VALUES (@oid, @tid, @tname, @txt, @plan, @parts)
                """, conn, tx);
            insDiag.Parameters.AddWithValue("@oid", orderId);
            insDiag.Parameters.AddWithValue("@tid", techId ?? user.id);
            insDiag.Parameters.AddWithValue("@tname", string.IsNullOrEmpty(techName) ? user.name : techName);
            insDiag.Parameters.AddWithValue("@txt", diagnosis);
            insDiag.Parameters.AddWithValue("@plan", servicePlan);
            insDiag.Parameters.AddWithValue("@parts", reqParts);
            await insDiag.ExecuteNonQueryAsync();
        }

        await using var insH = new SqlCommand("""
            INSERT INTO dbo.os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
            VALUES (@oid, @uid, @uname, N'OS Cadastrada', N'status', N'', @st)
            """, conn, tx);
        insH.Parameters.AddWithValue("@oid", orderId);
        insH.Parameters.AddWithValue("@uid", user.id);
        insH.Parameters.AddWithValue("@uname", user.name);
        insH.Parameters.AddWithValue("@st", status);
        await insH.ExecuteNonQueryAsync();

        await tx.CommitAsync();
        await LogAuditAsync(conn, user, "CREATE_OS", "service_order", orderId, $"Criada OS {osNumber}");
        return Results.Created($"/api/orders/{orderId}", new { id = orderId, os_number = osNumber, public_token = publicToken });
    }
    catch (Exception ex)
    {
        await tx.RollbackAsync();
        return Results.Json(new { error = $"Erro ao cadastrar Ordem de Serviço: {ex.Message}" }, statusCode: 500);
    }
});

app.MapPut("/api/orders/{id:int}", async (int id, JsonElement body, HttpContext ctx, SqlConnectionFactory factory, SecurityService sec) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_edit_os");
    if (err != null) return err;

    await using var getCmd = new SqlCommand("SELECT * FROM dbo.service_orders WHERE id = @id", conn);
    getCmd.Parameters.AddWithValue("@id", id);
    var existing = await ReadOneAsync(getCmd);
    if (existing == null) return Results.NotFound(new { error = "Ordem de Serviço não encontrada." });

    var canEditDiagnosis = PermissionService.HasPermission(user!, "can_edit_diagnosis");
    var existingStatus = DictStr(existing, "status");
    var reqStatus = GetStr(body, "status");
    var nextStatus = PermissionService.OsStatuses.Contains(reqStatus) ? reqStatus : existingStatus;
    var existingDiag = DictStr(existing, "technical_diagnosis");
    var nextDiagnosis = canEditDiagnosis && HasProp(body, "technical_diagnosis")
        ? GetStr(body, "technical_diagnosis")
        : existingDiag;

    var serviceVal = HasProp(body, "service_value") ? GetDec(body, "service_value") : DictDec(existing, "service_value");
    var partsVal = HasProp(body, "parts_value") ? GetDec(body, "parts_value") : DictDec(existing, "parts_value");
    var totalVal = HasProp(body, "total_value") && GetStr(body, "total_value") != ""
        ? GetDec(body, "total_value")
        : serviceVal + partsVal;

    int? techId = HasProp(body, "technician_id")
        ? GetInt(body, "technician_id")
        : (existing["technician_id"] == null ? null : Convert.ToInt32(existing["technician_id"]));
    var techName = HasProp(body, "technician_name") ? GetStr(body, "technician_name") : DictStr(existing, "technician_name");

    await using var tx = (SqlTransaction)await conn.BeginTransactionAsync();
    try
    {
        if (techId.HasValue && HasProp(body, "technician_id"))
        {
            await using var tCmd = new SqlCommand("SELECT name FROM dbo.users WHERE id = @id", conn, tx);
            tCmd.Parameters.AddWithValue("@id", techId.Value);
            var tn = await tCmd.ExecuteScalarAsync() as string;
            if (!string.IsNullOrEmpty(tn)) techName = tn;
        }

        var custId = Convert.ToInt32(existing["customer_id"]);
        if (body.TryGetProperty("customer", out var cust) && cust.ValueKind == JsonValueKind.Object)
        {
            await using var uC = new SqlCommand("""
                UPDATE dbo.customers
                SET name = COALESCE(NULLIF(@n, N''), name),
                    phone = COALESCE(NULLIF(@p, N''), phone),
                    address = CASE WHEN @hasAddr = 1 THEN @a ELSE address END,
                    email = CASE WHEN @hasEmail = 1 THEN @e ELSE email END,
                    updated_at = SYSDATETIME()
                WHERE id = @id
                """, conn, tx);
            uC.Parameters.AddWithValue("@n", GetStr(cust, "name").Trim());
            uC.Parameters.AddWithValue("@p", GetStr(cust, "phone").Trim());
            uC.Parameters.AddWithValue("@hasAddr", HasProp(cust, "address") ? 1 : 0);
            uC.Parameters.AddWithValue("@a", GetStr(cust, "address"));
            uC.Parameters.AddWithValue("@hasEmail", HasProp(cust, "email") ? 1 : 0);
            uC.Parameters.AddWithValue("@e", GetStr(cust, "email"));
            uC.Parameters.AddWithValue("@id", custId);
            await uC.ExecuteNonQueryAsync();

            if (HasProp(cust, "cpf") && !GetStr(cust, "cpf").Contains('*'))
            {
                var cpfDigits = SecurityService.NormalizeDigits(GetStr(cust, "cpf"));
                if (!string.IsNullOrEmpty(cpfDigits))
                {
                    await using var uCpf = new SqlCommand(
                        "UPDATE dbo.customers SET cpf_encrypted = @enc, cpf_hash = @h WHERE id = @id", conn, tx);
                    uCpf.Parameters.AddWithValue("@enc", sec.EncryptSensitive(SecurityService.FormatCpf(cpfDigits)));
                    uCpf.Parameters.AddWithValue("@h", sec.HashCpfForLookup(cpfDigits));
                    uCpf.Parameters.AddWithValue("@id", custId);
                    await uCpf.ExecuteNonQueryAsync();
                }
            }
        }

        if (body.TryGetProperty("device", out var dev) && dev.ValueKind == JsonValueKind.Object)
        {
            await using var uD = new SqlCommand("""
                UPDATE dbo.devices
                SET type = COALESCE(NULLIF(@t, N''), type),
                    brand = COALESCE(NULLIF(@b, N''), brand),
                    model = COALESCE(NULLIF(@m, N''), model),
                    serial_number = CASE WHEN @hasSn = 1 THEN @sn ELSE serial_number END,
                    accessories = CASE WHEN @hasAcc = 1 THEN @acc ELSE accessories END,
                    physical_condition = CASE WHEN @hasCond = 1 THEN @cond ELSE physical_condition END
                WHERE id = @id
                """, conn, tx);
            uD.Parameters.AddWithValue("@t", GetStr(dev, "type").Trim());
            uD.Parameters.AddWithValue("@b", GetStr(dev, "brand").Trim());
            uD.Parameters.AddWithValue("@m", GetStr(dev, "model").Trim());
            uD.Parameters.AddWithValue("@hasSn", HasProp(dev, "serial_number") ? 1 : 0);
            uD.Parameters.AddWithValue("@sn", GetStr(dev, "serial_number"));
            uD.Parameters.AddWithValue("@hasAcc", HasProp(dev, "accessories") ? 1 : 0);
            uD.Parameters.AddWithValue("@acc", GetStr(dev, "accessories"));
            uD.Parameters.AddWithValue("@hasCond", HasProp(dev, "physical_condition") ? 1 : 0);
            uD.Parameters.AddWithValue("@cond", GetStr(dev, "physical_condition"));
            uD.Parameters.AddWithValue("@id", Convert.ToInt32(existing["device_id"]));
            await uD.ExecuteNonQueryAsync();
        }

        var nextService = HasProp(body, "service_to_perform") ? GetStr(body, "service_to_perform") : DictStr(existing, "service_to_perform");
        var nextParts = HasProp(body, "required_parts") ? GetStr(body, "required_parts") : DictStr(existing, "required_parts");

        await using var uO = new SqlCommand("""
            UPDATE dbo.service_orders
            SET defect_description = @def, technical_diagnosis = @diag, service_to_perform = @srv,
                required_parts = @parts, service_value = @sv, parts_value = @pv, total_value = @tv,
                additional_notes = @notes, entry_date = @ed, delivery_forecast = @df,
                technician_id = @tid, technician_name = @tname, status = @st, updated_at = SYSDATETIME()
            WHERE id = @id
            """, conn, tx);
        uO.Parameters.AddWithValue("@def", HasProp(body, "defect_description") ? GetStr(body, "defect_description") : DictStr(existing, "defect_description"));
        uO.Parameters.AddWithValue("@diag", nextDiagnosis);
        uO.Parameters.AddWithValue("@srv", nextService);
        uO.Parameters.AddWithValue("@parts", nextParts);
        uO.Parameters.AddWithValue("@sv", serviceVal);
        uO.Parameters.AddWithValue("@pv", partsVal);
        uO.Parameters.AddWithValue("@tv", totalVal);
        uO.Parameters.AddWithValue("@notes", HasProp(body, "additional_notes") ? GetStr(body, "additional_notes") : DictStr(existing, "additional_notes"));
        uO.Parameters.AddWithValue("@ed", HasProp(body, "entry_date") ? GetStr(body, "entry_date") : DictStr(existing, "entry_date"));
        uO.Parameters.AddWithValue("@df", HasProp(body, "delivery_forecast") ? GetStr(body, "delivery_forecast") : DictStr(existing, "delivery_forecast"));
        uO.Parameters.AddWithValue("@tid", (object?)techId ?? DBNull.Value);
        uO.Parameters.AddWithValue("@tname", techName);
        uO.Parameters.AddWithValue("@st", nextStatus);
        uO.Parameters.AddWithValue("@id", id);
        await uO.ExecuteNonQueryAsync();

        static async Task AddHist(SqlConnection c, SqlTransaction t, int oid, AuthenticatedUser u, string action, string field, string oldV, string newV)
        {
            await using var h = new SqlCommand("""
                INSERT INTO dbo.os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
                VALUES (@oid, @uid, @uname, @act, @fld, @ov, @nv)
                """, c, t);
            h.Parameters.AddWithValue("@oid", oid);
            h.Parameters.AddWithValue("@uid", u.id);
            h.Parameters.AddWithValue("@uname", u.name);
            h.Parameters.AddWithValue("@act", action);
            h.Parameters.AddWithValue("@fld", field);
            h.Parameters.AddWithValue("@ov", oldV);
            h.Parameters.AddWithValue("@nv", newV);
            await h.ExecuteNonQueryAsync();
        }

        if (nextStatus != existingStatus)
            await AddHist(conn, tx, id, user!, "Alteração de Status", "status", existingStatus, nextStatus);

        if (nextDiagnosis != existingDiag)
        {
            await AddHist(conn, tx, id, user!, "Atualização de Diagnóstico", "technical_diagnosis", string.IsNullOrEmpty(existingDiag) ? "(vazio)" : existingDiag, nextDiagnosis);
            if (!string.IsNullOrWhiteSpace(nextDiagnosis))
            {
                await using var insDiag = new SqlCommand("""
                    INSERT INTO dbo.diagnostics (service_order_id, technician_id, technician_name, diagnosis_text, service_plan, required_parts)
                    VALUES (@oid, @tid, @tname, @txt, @plan, @parts)
                    """, conn, tx);
                insDiag.Parameters.AddWithValue("@oid", id);
                insDiag.Parameters.AddWithValue("@tid", user!.id);
                insDiag.Parameters.AddWithValue("@tname", user.name);
                insDiag.Parameters.AddWithValue("@txt", nextDiagnosis.Trim());
                insDiag.Parameters.AddWithValue("@plan", nextService);
                insDiag.Parameters.AddWithValue("@parts", nextParts);
                await insDiag.ExecuteNonQueryAsync();
            }
        }

        var oldTotal = DictDec(existing, "total_value");
        if (totalVal != oldTotal)
            await AddHist(conn, tx, id, user!, "Atualização de Valores", "total_value", $"R$ {oldTotal:F2}", $"R$ {totalVal:F2}");

        if (nextStatus == existingStatus && nextDiagnosis == existingDiag && totalVal == oldTotal)
            await AddHist(conn, tx, id, user!, "Dados da OS atualizados", "geral", "", "Informações editadas");

        await tx.CommitAsync();
        return Results.Ok(new { ok = true });
    }
    catch (Exception ex)
    {
        await tx.RollbackAsync();
        return Results.Json(new { error = $"Erro ao atualizar OS: {ex.Message}" }, statusCode: 500);
    }
});

app.MapPatch("/api/orders/{id:int}/status", async (int id, JsonElement body, HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_change_status");
    if (err != null) return err;

    var status = GetStr(body, "status");
    var note = GetStr(body, "note");
    if (!PermissionService.OsStatuses.Contains(status))
        return Results.BadRequest(new { error = "Status inválido." });

    await using var getCmd = new SqlCommand("SELECT id, status FROM dbo.service_orders WHERE id = @id", conn);
    getCmd.Parameters.AddWithValue("@id", id);
    var existing = await ReadOneAsync(getCmd);
    if (existing == null) return Results.NotFound(new { error = "Ordem de Serviço não encontrada." });

    await using var upd = new SqlCommand("UPDATE dbo.service_orders SET status = @st, updated_at = SYSDATETIME() WHERE id = @id", conn);
    upd.Parameters.AddWithValue("@st", status);
    upd.Parameters.AddWithValue("@id", id);
    await upd.ExecuteNonQueryAsync();

    await using var insH = new SqlCommand("""
        INSERT INTO dbo.os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
        VALUES (@oid, @uid, @uname, @act, N'status', @ov, @nv)
        """, conn);
    insH.Parameters.AddWithValue("@oid", id);
    insH.Parameters.AddWithValue("@uid", user!.id);
    insH.Parameters.AddWithValue("@uname", user.name);
    insH.Parameters.AddWithValue("@act", string.IsNullOrEmpty(note) ? "Alteração de Status" : $"Alteração de Status ({note})");
    insH.Parameters.AddWithValue("@ov", DictStr(existing, "status"));
    insH.Parameters.AddWithValue("@nv", status);
    await insH.ExecuteNonQueryAsync();

    return Results.Ok(new { ok = true, status });
});

app.MapPost("/api/orders/{id:int}/notes", async (int id, JsonElement body, HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_edit_os");
    if (err != null) return err;

    var note = GetStr(body, "note").Trim();
    if (string.IsNullOrEmpty(note)) return Results.BadRequest(new { error = "Digite uma observação." });

    await using var getCmd = new SqlCommand("SELECT additional_notes FROM dbo.service_orders WHERE id = @id", conn);
    getCmd.Parameters.AddWithValue("@id", id);
    var existing = await ReadOneAsync(getCmd);
    if (existing == null) return Results.NotFound(new { error = "OS não encontrada." });

    var line = $"[{DateTime.Now:dd/MM/yyyy HH:mm:ss} - {user!.name}] {note}";
    var prev = DictStr(existing, "additional_notes");
    var updated = string.IsNullOrEmpty(prev) ? line : $"{prev}\n{line}";

    await using var upd = new SqlCommand("UPDATE dbo.service_orders SET additional_notes = @n, updated_at = SYSDATETIME() WHERE id = @id", conn);
    upd.Parameters.AddWithValue("@n", updated);
    upd.Parameters.AddWithValue("@id", id);
    await upd.ExecuteNonQueryAsync();

    await using var insH = new SqlCommand("""
        INSERT INTO dbo.os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
        VALUES (@oid, @uid, @uname, N'Observação Adicionada', N'additional_notes', N'', @nv)
        """, conn);
    insH.Parameters.AddWithValue("@oid", id);
    insH.Parameters.AddWithValue("@uid", user.id);
    insH.Parameters.AddWithValue("@uname", user.name);
    insH.Parameters.AddWithValue("@nv", note);
    await insH.ExecuteNonQueryAsync();

    return Results.Ok(new { ok = true, additional_notes = updated });
});

app.MapPost("/api/orders/{id:int}/payments", async (int id, JsonElement body, HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_register_payments");
    if (err != null) return err;

    var amount = GetDec(body, "amount");
    var method = GetStr(body, "payment_method");
    if (amount <= 0) return Results.BadRequest(new { error = "Informe um valor de pagamento válido maior que zero." });
    if (string.IsNullOrEmpty(method)) return Results.BadRequest(new { error = "Selecione a forma de pagamento." });

    await using var getCmd = new SqlCommand("SELECT total_value FROM dbo.service_orders WHERE id = @id", conn);
    getCmd.Parameters.AddWithValue("@id", id);
    var order = await ReadOneAsync(getCmd);
    if (order == null) return Results.NotFound(new { error = "OS não encontrada." });

    var alreadyPaid = await GetPaidSumAsync(conn, id);
    var isPartial = alreadyPaid + amount < DictDec(order, "total_value");
    var dateStr = GetStr(body, "payment_date", DateTime.Now.ToString("yyyy-MM-dd"));

    await using var insP = new SqlCommand("""
        INSERT INTO dbo.payments (service_order_id, amount, payment_method, payment_date, is_partial, notes, created_by, created_by_name)
        VALUES (@oid, @amt, @m, @dt, @part, @notes, @cb, @cbn)
        """, conn);
    insP.Parameters.AddWithValue("@oid", id);
    insP.Parameters.AddWithValue("@amt", amount);
    insP.Parameters.AddWithValue("@m", method);
    insP.Parameters.AddWithValue("@dt", dateStr);
    insP.Parameters.AddWithValue("@part", isPartial);
    insP.Parameters.AddWithValue("@notes", GetStr(body, "notes").Trim());
    insP.Parameters.AddWithValue("@cb", user!.id);
    insP.Parameters.AddWithValue("@cbn", user.name);
    await insP.ExecuteNonQueryAsync();

    await using var insH = new SqlCommand("""
        INSERT INTO dbo.os_history (service_order_id, user_id, user_name, action, field_name, old_value, new_value)
        VALUES (@oid, @uid, @uname, N'Pagamento Registrado', N'payments', N'', @nv)
        """, conn);
    insH.Parameters.AddWithValue("@oid", id);
    insH.Parameters.AddWithValue("@uid", user.id);
    insH.Parameters.AddWithValue("@uname", user.name);
    insH.Parameters.AddWithValue("@nv", $"R$ {amount:F2} via {method}{(isPartial ? " (Parcial)" : " (Quitado)")}");
    await insH.ExecuteNonQueryAsync();

    await LogAuditAsync(conn, user, "REGISTER_PAYMENT", "service_order", id, $"R$ {amount:F2} ({method})");
    return Results.Created($"/api/orders/{id}", new { ok = true });
});

app.MapDelete("/api/orders/{id:int}", async (int id, HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_delete_os");
    if (err != null) return err;

    await using var getCmd = new SqlCommand("SELECT os_number FROM dbo.service_orders WHERE id = @id", conn);
    getCmd.Parameters.AddWithValue("@id", id);
    var osNum = await getCmd.ExecuteScalarAsync() as string;
    if (osNum == null) return Results.NotFound(new { error = "OS não encontrada." });

    await using var del = new SqlCommand("DELETE FROM dbo.service_orders WHERE id = @id", conn);
    del.Parameters.AddWithValue("@id", id);
    await del.ExecuteNonQueryAsync();

    await LogAuditAsync(conn, user, "DELETE_OS", "service_order", id, $"Excluída {osNum}");
    return Results.Ok(new { ok = true });
});

// ==================== CUSTOMERS ====================

app.MapGet("/api/customers", async (HttpContext ctx, SqlConnectionFactory factory, SecurityService sec) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn);
    if (err != null) return err;

    var q = ctx.Request.Query["q"].ToString().Trim();
    var canViewCpf = PermissionService.HasPermission(user!, "can_view_full_cpf");

    await using var cmd = new SqlCommand("""
        SELECT c.*,
               (SELECT COUNT(1) FROM dbo.service_orders so WHERE so.customer_id = c.id) AS os_count,
               COALESCE((SELECT SUM(so.total_value) FROM dbo.service_orders so WHERE so.customer_id = c.id AND so.status <> N'Cancelado'), 0) AS total_billed
        FROM dbo.customers c
        ORDER BY c.name ASC
        """, conn);
    var rows = await ReadAllAsync(cmd);

    var qLower = q.ToLowerInvariant();
    var qDigits = SecurityService.NormalizeDigits(q);
    var qCpfHash = qDigits.Length == 11 ? sec.HashCpfForLookup(qDigits) : "";

    var result = new List<Dictionary<string, object?>>();
    foreach (var row in rows)
    {
        var fullCpf = DictBool(row, "anonymized") ? "" : sec.DecryptSensitive(DictStr(row, "cpf_encrypted"));
        if (!string.IsNullOrEmpty(q))
        {
            var match = DictStr(row, "name").ToLowerInvariant().Contains(qLower)
                || DictStr(row, "email").ToLowerInvariant().Contains(qLower)
                || (!string.IsNullOrEmpty(qDigits) && SecurityService.NormalizeDigits(DictStr(row, "phone")).Contains(qDigits))
                || (!string.IsNullOrEmpty(qDigits) && SecurityService.NormalizeDigits(fullCpf).Contains(qDigits))
                || (!string.IsNullOrEmpty(qCpfHash) && DictStr(row, "cpf_hash") == qCpfHash);
            if (!match) continue;
        }
        var formatted = FormatCustomer(row, sec, canViewCpf);
        formatted["os_count"] = Convert.ToInt32(row["os_count"] ?? 0);
        formatted["total_billed"] = DictDec(row, "total_billed");
        result.Add(formatted);
    }
    return Results.Ok(result);
});

app.MapGet("/api/customers/{id:int}", async (int id, HttpContext ctx, SqlConnectionFactory factory, SecurityService sec) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn);
    if (err != null) return err;

    await using var cmd = new SqlCommand("SELECT * FROM dbo.customers WHERE id = @id", conn);
    cmd.Parameters.AddWithValue("@id", id);
    var row = await ReadOneAsync(cmd);
    if (row == null) return Results.NotFound(new { error = "Cliente não encontrado." });

    await using var oCmd = new SqlCommand("""
        SELECT so.*, d.type AS device_type, d.brand AS device_brand, d.model AS device_model,
               COALESCE((SELECT SUM(p.amount) FROM dbo.payments p WHERE p.service_order_id = so.id), 0) AS paid_amount
        FROM dbo.service_orders so
        JOIN dbo.devices d ON d.id = so.device_id
        WHERE so.customer_id = @id
        ORDER BY so.id DESC
        """, conn);
    oCmd.Parameters.AddWithValue("@id", id);
    var orders = await ReadAllAsync(oCmd);

    await using var dCmd = new SqlCommand("SELECT * FROM dbo.devices WHERE customer_id = @id ORDER BY id DESC", conn);
    dCmd.Parameters.AddWithValue("@id", id);
    var devices = await ReadAllAsync(dCmd);

    return Results.Ok(new
    {
        customer = FormatCustomer(row, sec, PermissionService.HasPermission(user!, "can_view_full_cpf")),
        orders,
        devices
    });
});

app.MapPost("/api/customers", async (JsonElement body, HttpContext ctx, SqlConnectionFactory factory, SecurityService sec) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_manage_customers");
    if (err != null) return err;

    var name = GetStr(body, "name").Trim();
    var phone = GetStr(body, "phone").Trim();
    if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(phone))
        return Results.BadRequest(new { error = "Nome e telefone são obrigatórios." });

    var cpfDigits = SecurityService.NormalizeDigits(GetStr(body, "cpf"));
    var cpfHash = string.IsNullOrEmpty(cpfDigits) ? "" : sec.HashCpfForLookup(cpfDigits);
    if (!string.IsNullOrEmpty(cpfHash))
    {
        await using var dup = new SqlCommand("SELECT TOP 1 id FROM dbo.customers WHERE cpf_hash = @h AND anonymized = 0", conn);
        dup.Parameters.AddWithValue("@h", cpfHash);
        if (await dup.ExecuteScalarAsync() != null)
            return Results.Conflict(new { error = "Já existe um cliente cadastrado com este CPF." });
    }

    await using var ins = new SqlCommand("""
        INSERT INTO dbo.customers (name, phone, cpf_encrypted, cpf_hash, address, email, lgpd_consent, notes)
        OUTPUT INSERTED.id
        VALUES (@n, @p, @enc, @h, @a, @e, @lgpd, @notes)
        """, conn);
    ins.Parameters.AddWithValue("@n", name);
    ins.Parameters.AddWithValue("@p", phone);
    ins.Parameters.AddWithValue("@enc", string.IsNullOrEmpty(cpfDigits) ? "" : sec.EncryptSensitive(SecurityService.FormatCpf(cpfDigits)));
    ins.Parameters.AddWithValue("@h", cpfHash);
    ins.Parameters.AddWithValue("@a", GetStr(body, "address").Trim());
    ins.Parameters.AddWithValue("@e", GetStr(body, "email").Trim());
    ins.Parameters.AddWithValue("@lgpd", GetBool(body, "lgpd_consent") == false ? false : true);
    ins.Parameters.AddWithValue("@notes", GetStr(body, "notes").Trim());
    var id = Convert.ToInt32(await ins.ExecuteScalarAsync());

    await LogAuditAsync(conn, user, "CREATE_CUSTOMER", "customer", id, $"Cliente cadastrado: {name}");
    return Results.Created($"/api/customers/{id}", new { id });
});

app.MapPut("/api/customers/{id:int}", async (int id, JsonElement body, HttpContext ctx, SqlConnectionFactory factory, SecurityService sec) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_manage_customers");
    if (err != null) return err;

    var name = GetStr(body, "name").Trim();
    var phone = GetStr(body, "phone").Trim();
    if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(phone))
        return Results.BadRequest(new { error = "Nome e telefone são obrigatórios." });

    await using var upd = new SqlCommand("""
        UPDATE dbo.customers
        SET name = @n, phone = @p, address = @a, email = @e, lgpd_consent = @lgpd, notes = @notes, updated_at = SYSDATETIME()
        WHERE id = @id
        """, conn);
    upd.Parameters.AddWithValue("@n", name);
    upd.Parameters.AddWithValue("@p", phone);
    upd.Parameters.AddWithValue("@a", GetStr(body, "address").Trim());
    upd.Parameters.AddWithValue("@e", GetStr(body, "email").Trim());
    upd.Parameters.AddWithValue("@lgpd", GetBool(body, "lgpd_consent") == false ? false : true);
    upd.Parameters.AddWithValue("@notes", GetStr(body, "notes").Trim());
    upd.Parameters.AddWithValue("@id", id);
    if (await upd.ExecuteNonQueryAsync() == 0)
        return Results.NotFound(new { error = "Cliente não encontrado." });

    if (HasProp(body, "cpf") && !GetStr(body, "cpf").Contains('*'))
    {
        var cpfDigits = SecurityService.NormalizeDigits(GetStr(body, "cpf"));
        await using var uCpf = new SqlCommand(
            "UPDATE dbo.customers SET cpf_encrypted = @enc, cpf_hash = @h WHERE id = @id", conn);
        uCpf.Parameters.AddWithValue("@enc", string.IsNullOrEmpty(cpfDigits) ? "" : sec.EncryptSensitive(SecurityService.FormatCpf(cpfDigits)));
        uCpf.Parameters.AddWithValue("@h", string.IsNullOrEmpty(cpfDigits) ? "" : sec.HashCpfForLookup(cpfDigits));
        uCpf.Parameters.AddWithValue("@id", id);
        await uCpf.ExecuteNonQueryAsync();
    }

    await LogAuditAsync(conn, user, "UPDATE_CUSTOMER", "customer", id, $"Cliente atualizado: {name}");
    return Results.Ok(new { ok = true });
});

app.MapPost("/api/customers/{id:int}/anonymize", async (int id, HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_anonymize_lgpd");
    if (err != null) return err;

    await using var getCmd = new SqlCommand("SELECT name FROM dbo.customers WHERE id = @id", conn);
    getCmd.Parameters.AddWithValue("@id", id);
    var oldName = await getCmd.ExecuteScalarAsync() as string;
    if (oldName == null) return Results.NotFound(new { error = "Cliente não encontrado." });

    await using var upd = new SqlCommand("""
        UPDATE dbo.customers
        SET name = @n, phone = N'(00) 00000-0000', cpf_encrypted = N'', cpf_hash = N'',
            address = N'Dados removidos conforme LGPD', email = N'',
            notes = N'Titular anonimizado via solicitação LGPD', anonymized = 1, updated_at = SYSDATETIME()
        WHERE id = @id
        """, conn);
    upd.Parameters.AddWithValue("@n", $"Titular Anonimizado #{id}");
    upd.Parameters.AddWithValue("@id", id);
    await upd.ExecuteNonQueryAsync();

    await LogAuditAsync(conn, user, "LGPD_ANONYMIZE", "customer", id, $"Dados pessoais anonimizados (antigo: {oldName})");
    return Results.Ok(new { ok = true });
});

// ==================== FINANCIAL ====================

app.MapGet("/api/financial", async (HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (_, _, err) = await RequireAuthAsync(ctx, conn, "can_view_financial");
    if (err != null) return err;

    var startDate = ctx.Request.Query["startDate"].ToString().Trim();
    var endDate = ctx.Request.Query["endDate"].ToString().Trim();
    var paymentMethod = ctx.Request.Query["paymentMethod"].ToString().Trim();

    await using var oCmd = new SqlCommand("""
        SELECT so.id, so.os_number, so.status, so.service_value, so.parts_value, so.total_value, so.entry_date,
               c.name AS customer_name, c.phone AS customer_phone,
               d.brand AS device_brand, d.model AS device_model,
               COALESCE((SELECT SUM(p.amount) FROM dbo.payments p WHERE p.service_order_id = so.id), 0) AS paid_amount
        FROM dbo.service_orders so
        JOIN dbo.customers c ON c.id = so.customer_id
        JOIN dbo.devices d ON d.id = so.device_id
        WHERE so.status <> N'Cancelado'
        ORDER BY so.entry_date DESC
        """, conn);
    var orders = await ReadAllAsync(oCmd);
    var filteredOrders = orders.Where(o =>
    {
        var d = DictStr(o, "entry_date");
        if (d.Length > 10) d = d[..10];
        if (!string.IsNullOrEmpty(startDate) && string.CompareOrdinal(d, startDate) < 0) return false;
        if (!string.IsNullOrEmpty(endDate) && string.CompareOrdinal(d, endDate) > 0) return false;
        return true;
    }).ToList();

    await using var pCmd = new SqlCommand("""
        SELECT p.*, so.os_number, so.total_value AS os_total, c.name AS customer_name
        FROM dbo.payments p
        JOIN dbo.service_orders so ON so.id = p.service_order_id
        JOIN dbo.customers c ON c.id = so.customer_id
        ORDER BY p.payment_date DESC, p.id DESC
        """, conn);
    var payments = await ReadAllAsync(pCmd);
    var filteredPayments = payments.Where(p =>
    {
        var d = DictStr(p, "payment_date");
        if (d.Length > 10) d = d[..10];
        if (!string.IsNullOrEmpty(startDate) && string.CompareOrdinal(d, startDate) < 0) return false;
        if (!string.IsNullOrEmpty(endDate) && string.CompareOrdinal(d, endDate) > 0) return false;
        if (!string.IsNullOrEmpty(paymentMethod) && paymentMethod != "Todos" && DictStr(p, "payment_method") != paymentMethod) return false;
        return true;
    }).ToList();

    var totalServicesValue = filteredOrders.Sum(o => DictDec(o, "total_value"));
    var totalReceived = filteredPayments.Sum(p => DictDec(p, "amount"));
    var totalPending = filteredOrders.Sum(o => Math.Max(0m, DictDec(o, "total_value") - DictDec(o, "paid_amount")));

    var partialOrders = filteredOrders
        .Where(o => DictDec(o, "paid_amount") > 0 && DictDec(o, "paid_amount") < DictDec(o, "total_value"))
        .Select(o => { o["pending_amount"] = Math.Max(0m, DictDec(o, "total_value") - DictDec(o, "paid_amount")); return o; })
        .ToList();

    var pendingOrders = filteredOrders
        .Where(o => DictDec(o, "paid_amount") < DictDec(o, "total_value"))
        .Select(o => { o["pending_amount"] = Math.Max(0m, DictDec(o, "total_value") - DictDec(o, "paid_amount")); return o; })
        .ToList();

    var methodTotals = new Dictionary<string, decimal>
    {
        ["Pix"] = 0m,
        ["Dinheiro"] = 0m,
        ["Cartão de Crédito"] = 0m,
        ["Cartão de Débito"] = 0m,
        ["Outros"] = 0m
    };
    foreach (var p in filteredPayments)
    {
        var m = DictStr(p, "payment_method");
        var key = methodTotals.ContainsKey(m) ? m : "Outros";
        methodTotals[key] += DictDec(p, "amount");
    }

    var revenueByDate = filteredPayments
        .GroupBy(p => { var d = DictStr(p, "payment_date"); return d.Length > 10 ? d[..10] : d; })
        .OrderBy(g => g.Key)
        .Select(g => new { date = g.Key, amount = g.Sum(p => DictDec(p, "amount")) })
        .ToList();

    var completedCount = filteredOrders.Count(o =>
        new[] { "Concluído", "Pronto para retirada", "Entregue" }.Contains(DictStr(o, "status")));

    return Results.Ok(new
    {
        summary = new
        {
            total_orders = filteredOrders.Count,
            completed_services_count = completedCount,
            total_services_value = totalServicesValue,
            total_received = totalReceived,
            total_pending = totalPending,
            partial_count = partialOrders.Count
        },
        methodTotals,
        partialOrders,
        pendingOrders,
        payments = filteredPayments,
        revenueByDate
    });
});

// ==================== SETTINGS & USERS ====================

app.MapGet("/api/settings", async (HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (_, _, err) = await RequireAuthAsync(ctx, conn);
    if (err != null) return err;

    await using var cmd = new SqlCommand("SELECT * FROM dbo.settings WHERE id = 1", conn);
    return Results.Ok(await ReadOneAsync(cmd) ?? new Dictionary<string, object?>());
});

app.MapPut("/api/settings", async (JsonElement body, HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_manage_settings");
    if (err != null) return err;

    var companyName = GetStr(body, "company_name").Trim();
    if (string.IsNullOrEmpty(companyName))
        return Results.BadRequest(new { error = "O nome da assistência técnica é obrigatório." });

    await using var upd = new SqlCommand("""
        UPDATE dbo.settings
        SET company_name = @name, company_document = @doc, company_phone = @phone,
            company_address = @addr, company_email = @email, logo_data_url = @logo,
            warranty_terms = @war, pdf_footer_notes = @footer,
            default_payment_conditions = @pay, lgpd_dpo_contact = @dpo, updated_at = SYSDATETIME()
        WHERE id = 1
        """, conn);
    upd.Parameters.AddWithValue("@name", companyName);
    upd.Parameters.AddWithValue("@doc", GetStr(body, "company_document").Trim());
    upd.Parameters.AddWithValue("@phone", GetStr(body, "company_phone").Trim());
    upd.Parameters.AddWithValue("@addr", GetStr(body, "company_address").Trim());
    upd.Parameters.AddWithValue("@email", GetStr(body, "company_email").Trim());
    upd.Parameters.AddWithValue("@logo", GetStr(body, "logo_data_url"));
    upd.Parameters.AddWithValue("@war", GetStr(body, "warranty_terms"));
    upd.Parameters.AddWithValue("@footer", GetStr(body, "pdf_footer_notes"));
    upd.Parameters.AddWithValue("@pay", GetStr(body, "default_payment_conditions"));
    upd.Parameters.AddWithValue("@dpo", GetStr(body, "lgpd_dpo_contact").Trim());
    await upd.ExecuteNonQueryAsync();

    await LogAuditAsync(conn, user, "UPDATE_SETTINGS", "settings", 1, "Configurações da empresa atualizadas");
    return Results.Ok(new { ok = true });
});

app.MapGet("/api/users", async (HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (_, _, err) = await RequireAuthAsync(ctx, conn, "can_manage_users");
    if (err != null) return err;

    await using var cmd = new SqlCommand("SELECT * FROM dbo.users ORDER BY id ASC", conn);
    var rows = await ReadAllAsync(cmd);
    return Results.Ok(new
    {
        users = rows.Select(SanitizeUser).ToList(),
        rolePresets = PermissionService.RolePresets
    });
});

app.MapPost("/api/users", async (JsonElement body, HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_manage_users");
    if (err != null) return err;

    var name = GetStr(body, "name").Trim();
    var username = GetStr(body, "username").Trim().ToLowerInvariant();
    var password = GetStr(body, "password");
    if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(username) || string.IsNullOrEmpty(password))
        return Results.BadRequest(new { error = "Nome, usuário e senha são obrigatórios." });

    await using var dup = new SqlCommand("SELECT TOP 1 id FROM dbo.users WHERE LOWER(username) = @u", conn);
    dup.Parameters.AddWithValue("@u", username);
    if (await dup.ExecuteScalarAsync() != null)
        return Results.Conflict(new { error = "Este nome de usuário já está em uso." });

    var role = GetStr(body, "role");
    var validRole = PermissionService.RolePresets.ContainsKey(role) ? role : "atendente";
    var permJson = body.TryGetProperty("permissions", out var permsEl) && permsEl.ValueKind == JsonValueKind.Object
        ? permsEl.GetRawText()
        : JsonSerializer.Serialize(PermissionService.RolePresets[validRole].permissions);

    await using var ins = new SqlCommand("""
        INSERT INTO dbo.users (name, username, email, password_hash, role, permissions_json, active)
        OUTPUT INSERTED.id
        VALUES (@n, @u, @e, @h, @r, @p, @a)
        """, conn);
    ins.Parameters.AddWithValue("@n", name);
    ins.Parameters.AddWithValue("@u", username);
    ins.Parameters.AddWithValue("@e", GetStr(body, "email").Trim());
    ins.Parameters.AddWithValue("@h", SecurityService.HashPassword(password));
    ins.Parameters.AddWithValue("@r", validRole);
    ins.Parameters.AddWithValue("@p", permJson);
    ins.Parameters.AddWithValue("@a", GetBool(body, "active") == false ? false : true);
    var id = Convert.ToInt32(await ins.ExecuteScalarAsync());

    await LogAuditAsync(conn, user, "CREATE_USER", "user", id, $"Criado usuário {username} ({validRole})");
    return Results.Created($"/api/users/{id}", new { id });
});

app.MapPut("/api/users/{id:int}", async (int id, JsonElement body, HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (user, _, err) = await RequireAuthAsync(ctx, conn, "can_manage_users");
    if (err != null) return err;

    await using var getCmd = new SqlCommand("SELECT * FROM dbo.users WHERE id = @id", conn);
    getCmd.Parameters.AddWithValue("@id", id);
    var existing = await ReadOneAsync(getCmd);
    if (existing == null) return Results.NotFound(new { error = "Usuário não encontrado." });

    var role = GetStr(body, "role");
    var validRole = PermissionService.RolePresets.ContainsKey(role) ? role : DictStr(existing, "role");
    var permJson = body.TryGetProperty("permissions", out var permsEl) && permsEl.ValueKind == JsonValueKind.Object
        ? permsEl.GetRawText()
        : DictStr(existing, "permissions_json");

    await using var upd = new SqlCommand("""
        UPDATE dbo.users
        SET name = @n, email = @e, role = @r, permissions_json = @p, active = @a
        WHERE id = @id
        """, conn);
    upd.Parameters.AddWithValue("@n", string.IsNullOrEmpty(GetStr(body, "name").Trim()) ? DictStr(existing, "name") : GetStr(body, "name").Trim());
    upd.Parameters.AddWithValue("@e", HasProp(body, "email") ? GetStr(body, "email").Trim() : DictStr(existing, "email"));
    upd.Parameters.AddWithValue("@r", validRole);
    upd.Parameters.AddWithValue("@p", permJson);
    upd.Parameters.AddWithValue("@a", GetBool(body, "active") ?? DictBool(existing, "active"));
    upd.Parameters.AddWithValue("@id", id);
    await upd.ExecuteNonQueryAsync();

    var pwd = GetStr(body, "password").Trim();
    if (!string.IsNullOrEmpty(pwd))
    {
        await using var uPwd = new SqlCommand("UPDATE dbo.users SET password_hash = @h WHERE id = @id", conn);
        uPwd.Parameters.AddWithValue("@h", SecurityService.HashPassword(pwd));
        uPwd.Parameters.AddWithValue("@id", id);
        await uPwd.ExecuteNonQueryAsync();
    }

    await LogAuditAsync(conn, user, "UPDATE_USER", "user", id, $"Atualizado usuário {DictStr(existing, "username")}");
    return Results.Ok(new { ok = true });
});

app.MapGet("/api/audit-logs", async (HttpContext ctx, SqlConnectionFactory factory) =>
{
    await using var conn = await factory.OpenAsync();
    var (_, _, err) = await RequireAuthAsync(ctx, conn, "can_manage_settings");
    if (err != null) return err;

    await using var cmd = new SqlCommand("SELECT TOP 60 * FROM dbo.audit_logs ORDER BY id DESC", conn);
    return Results.Ok(await ReadAllAsync(cmd));
});

app.MapGet("/api/health", async (SqlConnectionFactory factory) =>
{
    try
    {
        await using var conn = await factory.OpenAsync();
        await using var cmd = new SqlCommand("SELECT 1", conn);
        await cmd.ExecuteScalarAsync();
        return Results.Ok(new { status = "ok", database = "connected" });
    }
    catch
    {
        return Results.Json(new { status = "degraded", database = "unreachable" }, statusCode: 503);
    }
});

// Serve o frontend React (wwwroot/ em produção publicada ou dist/ em desenvolvimento)
var wwwrootDir = Path.Combine(app.Environment.ContentRootPath, "wwwroot");
var distDir = Directory.Exists(wwwrootDir)
    ? wwwrootDir
    : Path.GetFullPath(Path.Combine(app.Environment.ContentRootPath, "..", "dist"));
if (Directory.Exists(distDir))
{
    var provider = new PhysicalFileProvider(distDir);
    app.UseStaticFiles(new StaticFileOptions { FileProvider = provider });
    app.MapFallback(async ctx =>
    {
        if (ctx.Request.Path.StartsWithSegments("/api"))
        {
            ctx.Response.StatusCode = 404;
            return;
        }
        ctx.Response.ContentType = "text/html; charset=utf-8";
        await ctx.Response.SendFileAsync(Path.Combine(distDir, "index.html"));
    });
}

app.Run();
