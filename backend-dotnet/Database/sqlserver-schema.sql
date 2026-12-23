-- ============================================================
-- ELETRONICA DIGITAL - SISTEMA DE ORDENS DE SERVICO (SQL SERVER)
-- Compativel com SQL Server 2016+ / SSMS / Azure Data Studio
-- ============================================================

IF DB_ID(N'EletronicaDigitalOS') IS NULL
BEGIN
    CREATE DATABASE EletronicaDigitalOS;
END
GO

USE EletronicaDigitalOS;
GO

IF OBJECT_ID(N'dbo.audit_logs', N'U') IS NULL
BEGIN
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
END
GO

IF OBJECT_ID(N'dbo.settings', N'U') IS NULL
BEGIN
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
END
GO

IF OBJECT_ID(N'dbo.users', N'U') IS NULL
BEGIN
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
END
GO

IF OBJECT_ID(N'dbo.sessions', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.sessions (
        token NVARCHAR(128) NOT NULL PRIMARY KEY,
        user_id INT NOT NULL,
        expires_at DATETIME2 NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
        CONSTRAINT FK_sessions_users
            FOREIGN KEY (user_id) REFERENCES dbo.users(id) ON DELETE CASCADE
    );
END
GO

IF OBJECT_ID(N'dbo.customers', N'U') IS NULL
BEGIN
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
END
GO

IF OBJECT_ID(N'dbo.devices', N'U') IS NULL
BEGIN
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
        CONSTRAINT FK_devices_customers
            FOREIGN KEY (customer_id) REFERENCES dbo.customers(id) ON DELETE CASCADE
    );
END
GO

IF OBJECT_ID(N'dbo.service_orders', N'U') IS NULL
BEGIN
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
        CONSTRAINT CK_service_orders_status CHECK (
            status IN (
                N'Recebido',
                N'Em análise',
                N'Aguardando aprovação',
                N'Aguardando peças',
                N'Em manutenção',
                N'Concluído',
                N'Pronto para retirada',
                N'Entregue',
                N'Cancelado'
            )
        ),
        CONSTRAINT FK_service_orders_customers
            FOREIGN KEY (customer_id) REFERENCES dbo.customers(id) ON DELETE NO ACTION,
        CONSTRAINT FK_service_orders_devices
            FOREIGN KEY (device_id) REFERENCES dbo.devices(id) ON DELETE NO ACTION,
        CONSTRAINT FK_service_orders_technician
            FOREIGN KEY (technician_id) REFERENCES dbo.users(id) ON DELETE NO ACTION,
        CONSTRAINT FK_service_orders_created_by
            FOREIGN KEY (created_by) REFERENCES dbo.users(id) ON DELETE NO ACTION
    );
END
GO

IF OBJECT_ID(N'dbo.diagnostics', N'U') IS NULL
BEGIN
    CREATE TABLE dbo.diagnostics (
        id INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
        service_order_id INT NOT NULL,
        technician_id INT NULL,
        technician_name NVARCHAR(150) NOT NULL DEFAULT N'',
        diagnosis_text NVARCHAR(MAX) NOT NULL,
        service_plan NVARCHAR(MAX) NOT NULL DEFAULT N'',
        required_parts NVARCHAR(MAX) NOT NULL DEFAULT N'',
        created_at DATETIME2 NOT NULL DEFAULT SYSDATETIME(),
        CONSTRAINT FK_diagnostics_service_orders
            FOREIGN KEY (service_order_id) REFERENCES dbo.service_orders(id) ON DELETE CASCADE,
        CONSTRAINT FK_diagnostics_users
            FOREIGN KEY (technician_id) REFERENCES dbo.users(id) ON DELETE SET NULL
    );
END
GO

IF OBJECT_ID(N'dbo.payments', N'U') IS NULL
BEGIN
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
        CONSTRAINT FK_payments_service_orders
            FOREIGN KEY (service_order_id) REFERENCES dbo.service_orders(id) ON DELETE CASCADE,
        CONSTRAINT FK_payments_users
            FOREIGN KEY (created_by) REFERENCES dbo.users(id) ON DELETE SET NULL
    );
END
GO

IF OBJECT_ID(N'dbo.os_history', N'U') IS NULL
BEGIN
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
        CONSTRAINT FK_os_history_service_orders
            FOREIGN KEY (service_order_id) REFERENCES dbo.service_orders(id) ON DELETE CASCADE
    );
END
GO

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'idx_customers_cpf_hash' AND object_id = OBJECT_ID(N'dbo.customers'))
    CREATE INDEX idx_customers_cpf_hash ON dbo.customers(cpf_hash);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'idx_customers_name' AND object_id = OBJECT_ID(N'dbo.customers'))
    CREATE INDEX idx_customers_name ON dbo.customers(name);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'idx_os_number' AND object_id = OBJECT_ID(N'dbo.service_orders'))
    CREATE INDEX idx_os_number ON dbo.service_orders(os_number);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'idx_os_status' AND object_id = OBJECT_ID(N'dbo.service_orders'))
    CREATE INDEX idx_os_status ON dbo.service_orders(status);

IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'idx_os_public_token' AND object_id = OBJECT_ID(N'dbo.service_orders'))
    CREATE UNIQUE INDEX idx_os_public_token
        ON dbo.service_orders(public_token)
        WHERE public_token IS NOT NULL;
GO
