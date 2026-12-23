using System.Text.Json;
using EletronicaDigital.Api.Services;
using Microsoft.Data.SqlClient;

namespace EletronicaDigital.Api.Database;

public static class DbInitializer
{
    public static async Task InitializeAsync(SqlConnectionFactory factory, ILogger logger)
    {
        await using var conn = await factory.OpenAsync();

        // Cria tabelas e índices se ainda não existirem (idempotente)
        const string schemaSql = """
            IF OBJECT_ID(N'dbo.audit_logs', N'U') IS NULL
            CREATE TABLE dbo.audit_logs (
                id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
                user_id INT NULL,
                user_name NVARCHAR(150) NOT NULL DEFAULT N'',
                event_type NVARCHAR(80) NOT NULL,
                target_type NVARCHAR(80) NOT NULL DEFAULT N'',
                target_id NVARCHAR(80) NOT NULL DEFAULT N'',
                details NVARCHAR(MAX) NOT NULL DEFAULT N'',
                created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME()
            );

            IF OBJECT_ID(N'dbo.settings', N'U') IS NULL
            CREATE TABLE dbo.settings (
                id INT NOT NULL PRIMARY KEY CHECK (id = 1),
                company_name NVARCHAR(200) NOT NULL,
                company_document NVARCHAR(40) NOT NULL DEFAULT N'',
                company_phone NVARCHAR(40) NOT NULL DEFAULT N'',
                company_address NVARCHAR(300) NOT NULL DEFAULT N'',
                company_email NVARCHAR(180) NOT NULL DEFAULT N'',
                logo_data_url NVARCHAR(MAX) NOT NULL DEFAULT N'',
                warranty_terms NVARCHAR(MAX) NOT NULL DEFAULT N'',
                pdf_footer_notes NVARCHAR(MAX) NOT NULL DEFAULT N'',
                default_payment_conditions NVARCHAR(MAX) NOT NULL DEFAULT N'',
                lgpd_dpo_contact NVARCHAR(180) NOT NULL DEFAULT N'',
                updated_at DATETIME2 NOT NULL DEFAULT SYSDATETIME()
            );

            IF OBJECT_ID(N'dbo.users', N'U') IS NULL
            CREATE TABLE dbo.users (
                id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
                name NVARCHAR(150) NOT NULL,
                username NVARCHAR(80) NOT NULL UNIQUE,
                email NVARCHAR(180) NOT NULL DEFAULT N'',
                password_hash NVARCHAR(255) NOT NULL,
                role NVARCHAR(40) NOT NULL DEFAULT N'atendente',
                permissions_json NVARCHAR(MAX) NOT NULL DEFAULT N'{}',
                active BIT NOT NULL DEFAULT 1,
                created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME()
            );

            IF OBJECT_ID(N'dbo.sessions', N'U') IS NULL
            CREATE TABLE dbo.sessions (
                token NVARCHAR(128) NOT NULL PRIMARY KEY,
                user_id INT NOT NULL,
                expires_at DATETIME2 NOT NULL,
                created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
                CONSTRAINT FK_sessions_users FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE CASCADE
            );

            IF OBJECT_ID(N'dbo.customers', N'U') IS NULL
            CREATE TABLE dbo.customers (
                id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
                name NVARCHAR(200) NOT NULL,
                phone NVARCHAR(40) NOT NULL,
                cpf_encrypted NVARCHAR(500) NOT NULL DEFAULT N'',
                cpf_hash NVARCHAR(128) NOT NULL DEFAULT N'',
                address NVARCHAR(300) NOT NULL DEFAULT N'',
                email NVARCHAR(180) NOT NULL DEFAULT N'',
                lgpd_consent BIT NOT NULL DEFAULT 1,
                lgpd_consent_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
                anonymized BIT NOT NULL DEFAULT 0,
                notes NVARCHAR(MAX) NOT NULL DEFAULT N'',
                created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
                updated_at DATETIME2 NOT NULL DEFAULT SYSDATETIME()
            );

            IF OBJECT_ID(N'dbo.devices', N'U') IS NULL
            CREATE TABLE dbo.devices (
                id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
                customer_id INT NOT NULL,
                type NVARCHAR(60) NOT NULL,
                brand NVARCHAR(100) NOT NULL,
                model NVARCHAR(150) NOT NULL,
                serial_number NVARCHAR(120) NOT NULL DEFAULT N'',
                accessories NVARCHAR(MAX) NOT NULL DEFAULT N'',
                physical_condition NVARCHAR(MAX) NOT NULL DEFAULT N'',
                created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
                CONSTRAINT FK_devices_customers FOREIGN KEY (customer_id) REFERENCES dbo.customers(id) ON DELETE CASCADE
            );

            IF OBJECT_ID(N'dbo.service_orders', N'U') IS NULL
            CREATE TABLE dbo.service_orders (
                id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
                os_number NVARCHAR(40) NOT NULL UNIQUE,
                customer_id INT NOT NULL,
                device_id INT NOT NULL,
                defect_description NVARCHAR(MAX) NOT NULL,
                technical_diagnosis NVARCHAR(MAX) NOT NULL DEFAULT N'',
                service_to_perform NVARCHAR(MAX) NOT NULL DEFAULT N'',
                required_parts NVARCHAR(MAX) NOT NULL DEFAULT N'',
                service_value DECIMAL(12,2) NOT NULL DEFAULT 0,
                parts_value DECIMAL(12,2) NOT NULL DEFAULT 0,
                total_value DECIMAL(12,2) NOT NULL DEFAULT 0,
                additional_notes NVARCHAR(MAX) NOT NULL DEFAULT N'',
                entry_date NVARCHAR(40) NOT NULL,
                delivery_forecast NVARCHAR(40) NOT NULL DEFAULT N'',
                technician_id INT NULL,
                technician_name NVARCHAR(150) NOT NULL DEFAULT N'',
                status NVARCHAR(40) NOT NULL DEFAULT N'Recebido',
                public_token NVARCHAR(64) NULL,
                created_by INT NULL,
                created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
                updated_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
                CONSTRAINT FK_service_orders_customers FOREIGN KEY (customer_id) REFERENCES dbo.customers(id) ON DELETE NO ACTION,
                CONSTRAINT FK_service_orders_devices FOREIGN KEY (device_id) REFERENCES dbo.devices(id) ON DELETE NO ACTION,
                CONSTRAINT FK_service_orders_technician FOREIGN KEY (technician_id) REFERENCES dbo.users(id) ON DELETE NO ACTION,
                CONSTRAINT FK_service_orders_created_by FOREIGN KEY (created_by) REFERENCES dbo.users(id) ON DELETE NO ACTION
            );

            IF OBJECT_ID(N'dbo.diagnostics', N'U') IS NULL
            CREATE TABLE dbo.diagnostics (
                id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
                service_order_id INT NOT NULL,
                technician_id INT NULL,
                technician_name NVARCHAR(150) NOT NULL DEFAULT N'',
                diagnosis_text NVARCHAR(MAX) NOT NULL,
                service_plan NVARCHAR(MAX) NOT NULL DEFAULT N'',
                required_parts NVARCHAR(MAX) NOT NULL DEFAULT N'',
                created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
                CONSTRAINT FK_diagnostics_service_orders FOREIGN KEY (service_order_id) REFERENCES dbo.service_orders(id) ON DELETE CASCADE,
                CONSTRAINT FK_diagnostics_users FOREIGN KEY (technician_id) REFERENCES dbo.users(id) ON DELETE SET NULL
            );

            IF OBJECT_ID(N'dbo.payments', N'U') IS NULL
            CREATE TABLE dbo.payments (
                id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
                service_order_id INT NOT NULL,
                amount DECIMAL(12,2) NOT NULL,
                payment_method NVARCHAR(60) NOT NULL,
                payment_date NVARCHAR(20) NOT NULL,
                is_partial BIT NOT NULL DEFAULT 0,
                notes NVARCHAR(MAX) NOT NULL DEFAULT N'',
                created_by INT NULL,
                created_by_name NVARCHAR(150) NOT NULL DEFAULT N'',
                created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
                CONSTRAINT FK_payments_service_orders FOREIGN KEY (service_order_id) REFERENCES dbo.service_orders(id) ON DELETE CASCADE,
                CONSTRAINT FK_payments_users FOREIGN KEY (created_by) REFERENCES dbo.users(id) ON DELETE SET NULL
            );

            IF OBJECT_ID(N'dbo.os_history', N'U') IS NULL
            CREATE TABLE dbo.os_history (
                id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
                service_order_id INT NOT NULL,
                user_id INT NULL,
                user_name NVARCHAR(150) NOT NULL,
                action NVARCHAR(150) NOT NULL,
                field_name NVARCHAR(80) NOT NULL DEFAULT N'',
                old_value NVARCHAR(MAX) NOT NULL DEFAULT N'',
                new_value NVARCHAR(MAX) NOT NULL DEFAULT N'',
                created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
                CONSTRAINT FK_os_history_service_orders FOREIGN KEY (service_order_id) REFERENCES dbo.service_orders(id) ON DELETE CASCADE
            );

            IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'idx_os_public_token' AND object_id = OBJECT_ID(N'dbo.service_orders'))
                CREATE UNIQUE INDEX idx_os_public_token ON dbo.service_orders(public_token) WHERE public_token IS NOT NULL;
            """;

        await using (var cmd = new SqlCommand(schemaSql, conn))
        {
            await cmd.ExecuteNonQueryAsync();
        }

        // Seed settings se vazio
        await using (var checkSettings = new SqlCommand("SELECT COUNT(1) FROM dbo.settings", conn))
        {
            if (Convert.ToInt32(await checkSettings.ExecuteScalarAsync()) == 0)
            {
                const string insertSettings = """
                    INSERT INTO dbo.settings (
                        id, company_name, company_document, company_phone, company_address,
                        company_email, logo_data_url, warranty_terms, pdf_footer_notes,
                        default_payment_conditions, lgpd_dpo_contact
                    ) VALUES (
                        1, @name, @doc, @phone, @addr, @email, N'', @warranty, @footer, @payment, @dpo
                    )
                    """;
                await using var cmd = new SqlCommand(insertSettings, conn);
                cmd.Parameters.AddWithValue("@name", "Eletrônica Digital");
                cmd.Parameters.AddWithValue("@doc", "42.815.930/0001-64");
                cmd.Parameters.AddWithValue("@phone", "(11) 99420-8810");
                cmd.Parameters.AddWithValue("@addr", "Av. Paulista, 1450 - Loja 12, Bela Vista, São Paulo - SP");
                cmd.Parameters.AddWithValue("@email", "contato@eletronicadigital.com.br");
                cmd.Parameters.AddWithValue("@warranty", "1. Garantia de 90 (noventa) dias sobre o serviço executado e peças substituídas, conforme Art. 26 do CDC.\n2. Aparelhos não retirados em até 90 dias poderão ter taxa de guarda.\n3. O orçamento tem validade de 15 dias corridos.");
                cmd.Parameters.AddWithValue("@footer", "Eletrônica Digital — Protegemos seus dados conforme a LGPD (Lei nº 13.709/2018).");
                cmd.Parameters.AddWithValue("@payment", "Pix, Dinheiro, Cartão de Débito ou Cartão de Crédito em até 3x sem juros.");
                cmd.Parameters.AddWithValue("@dpo", "privacidade@eletronicadigital.com.br");
                await cmd.ExecuteNonQueryAsync();
            }
        }

        // Seed usuários se vazio (somente Admin e Técnico — sem Juliana Costa)
        await using (var checkUsers = new SqlCommand("SELECT COUNT(1) FROM dbo.users", conn))
        {
            if (Convert.ToInt32(await checkUsers.ExecuteScalarAsync()) == 0)
            {
                await InsertUser(conn, "Carlos Eduardo (Admin)", "admin", "admin@eletronicadigital.com.br", "admin123", "admin");
                await InsertUser(conn, "Rafael Mendes (Técnico)", "tecnico", "rafael@eletronicadigital.com.br", "tec123", "tecnico");
                logger.LogInformation("Usuários iniciais criados: admin / admin123 e tecnico / tec123");
            }
        }

        // Se o script SQL manual foi executado com placeholder, atualiza para hashes PBKDF2 reais
        await using (var fixAdmin = new SqlCommand(
            "UPDATE dbo.users SET password_hash = @hash WHERE username = N'admin' AND password_hash = N'SUBSTITUA_PELO_HASH_SCRYPT_DO_APP'", conn))
        {
            fixAdmin.Parameters.AddWithValue("@hash", SecurityService.HashPassword("admin123"));
            await fixAdmin.ExecuteNonQueryAsync();
        }
        await using (var fixTec = new SqlCommand(
            "UPDATE dbo.users SET password_hash = @hash WHERE username = N'tecnico' AND password_hash = N'SUBSTITUA_PELO_HASH_SCRYPT_DO_APP'", conn))
        {
            fixTec.Parameters.AddWithValue("@hash", SecurityService.HashPassword("tec123"));
            await fixTec.ExecuteNonQueryAsync();
        }

        // Backfill public_token em OS antigas sem token
        var missingIds = new List<int>();
        await using (var findMissing = new SqlCommand(
            "SELECT id FROM dbo.service_orders WHERE public_token IS NULL OR public_token = N''", conn))
        await using (var reader = await findMissing.ExecuteReaderAsync())
        {
            while (await reader.ReadAsync()) missingIds.Add(reader.GetInt32(0));
        }
        foreach (var id in missingIds)
        {
            await using var upd = new SqlCommand("UPDATE dbo.service_orders SET public_token = @tok WHERE id = @id", conn);
            upd.Parameters.AddWithValue("@tok", SecurityService.GeneratePublicToken());
            upd.Parameters.AddWithValue("@id", id);
            await upd.ExecuteNonQueryAsync();
        }
    }

    private static async Task InsertUser(SqlConnection conn, string name, string username, string email, string password, string role)
    {
        var perms = JsonSerializer.Serialize(PermissionService.RolePresets[role].permissions);
        const string sql = """
            INSERT INTO dbo.users (name, username, email, password_hash, role, permissions_json, active)
            VALUES (@name, @username, @email, @hash, @role, @perms, 1)
            """;
        await using var cmd = new SqlCommand(sql, conn);
        cmd.Parameters.AddWithValue("@name", name);
        cmd.Parameters.AddWithValue("@username", username);
        cmd.Parameters.AddWithValue("@email", email);
        cmd.Parameters.AddWithValue("@hash", SecurityService.HashPassword(password));
        cmd.Parameters.AddWithValue("@role", role);
        cmd.Parameters.AddWithValue("@perms", perms);
        await cmd.ExecuteNonQueryAsync();
    }
}
