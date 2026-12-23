using System.Text.Json;

namespace EletronicaDigital.Api.Services;

public static class PermissionService
{
    public static readonly string[] OsStatuses =
    [
        "Recebido",
        "Em análise",
        "Aguardando aprovação",
        "Aguardando peças",
        "Em manutenção",
        "Concluído",
        "Pronto para retirada",
        "Entregue",
        "Cancelado"
    ];

    public static readonly Dictionary<string, RolePreset> RolePresets = new()
    {
        ["admin"] = new RolePreset("Administrador", new Dictionary<string, bool>
        {
            ["can_view_dashboard"] = true,
            ["can_create_os"] = true,
            ["can_edit_os"] = true,
            ["can_delete_os"] = true,
            ["can_edit_diagnosis"] = true,
            ["can_change_status"] = true,
            ["can_manage_customers"] = true,
            ["can_view_full_cpf"] = true,
            ["can_anonymize_lgpd"] = true,
            ["can_view_financial"] = true,
            ["can_register_payments"] = true,
            ["can_manage_settings"] = true,
            ["can_manage_users"] = true
        }),
        ["tecnico"] = new RolePreset("Técnico", new Dictionary<string, bool>
        {
            ["can_view_dashboard"] = true,
            ["can_create_os"] = true,
            ["can_edit_os"] = true,
            ["can_delete_os"] = false,
            ["can_edit_diagnosis"] = true,
            ["can_change_status"] = true,
            ["can_manage_customers"] = true,
            ["can_view_full_cpf"] = false,
            ["can_anonymize_lgpd"] = false,
            ["can_view_financial"] = false,
            ["can_register_payments"] = false,
            ["can_manage_settings"] = false,
            ["can_manage_users"] = false
        }),
        ["atendente"] = new RolePreset("Atendente", new Dictionary<string, bool>
        {
            ["can_view_dashboard"] = true,
            ["can_create_os"] = true,
            ["can_edit_os"] = true,
            ["can_delete_os"] = false,
            ["can_edit_diagnosis"] = false,
            ["can_change_status"] = true,
            ["can_manage_customers"] = true,
            ["can_view_full_cpf"] = true,
            ["can_anonymize_lgpd"] = false,
            ["can_view_financial"] = true,
            ["can_register_payments"] = true,
            ["can_manage_settings"] = false,
            ["can_manage_users"] = false
        })
    };

    public static Dictionary<string, bool> ParsePermissions(string role, string? permissionsJson)
    {
        var basePreset = RolePresets.TryGetValue(role, out var preset)
            ? preset.permissions
            : RolePresets["atendente"].permissions;

        var merged = new Dictionary<string, bool>(basePreset);
        if (!string.IsNullOrWhiteSpace(permissionsJson))
        {
            try
            {
                var custom = JsonSerializer.Deserialize<Dictionary<string, bool>>(permissionsJson);
                if (custom != null)
                {
                    foreach (var kv in custom)
                        merged[kv.Key] = kv.Value;
                }
            }
            catch
            {
                // Mantém preset padrão se JSON estiver inválido
            }
        }
        return merged;
    }

    public static string GetRoleLabel(string role) =>
        RolePresets.TryGetValue(role, out var preset) ? preset.label : role;

    public static bool HasPermission(AuthenticatedUser user, string key) =>
        user.permissions.TryGetValue(key, out var allowed) && allowed;
}

public record RolePreset(string label, Dictionary<string, bool> permissions);

public record AuthenticatedUser(
    int id,
    string name,
    string username,
    string email,
    string role,
    string role_label,
    Dictionary<string, bool> permissions,
    bool active,
    string created_at
);
