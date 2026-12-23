# Publicação com Domínio Próprio e HTTPS (Eletrônica Digital OS)

O projeto está preparado para rodar em produção com **HTTPS real (cadeado válido)** em qualquer celular (Wi-Fi, 4G ou 5G) e gerar automaticamente links seguros para o WhatsApp.

## O que já foi preparado no código
- **Backend (`backend-dotnet/Program.cs`):**
  - `UseForwardedHeaders()` para proxies reversos/nuvem (`Caddy`, `Nginx`, `Cloudflare`, `Azure`, `Railway`, `Render`).
  - `UseHsts()` e `UseHttpsRedirection()` ativados em produção.
  - Cabeçalhos de segurança (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).
  - CORS restrito em produção via `Cors:AllowedOrigins` (mesmo domínio funciona sem precisar abrir CORS).
  - Endpoint de saúde **`GET /api/health`** (verifica conexão com o SQL Server).
  - Serve automaticamente o frontend compilado em `wwwroot/` (produção) ou `../dist` (desenvolvimento).
- **Configuração de produção:** `backend-dotnet/appsettings.Production.json` (sem senhas/chaves no código).
- **Container e HTTPS automático:** `Dockerfile`, `.dockerignore`, `docker-compose.yml` e `Caddyfile`.

---

## Variáveis de ambiente obrigatórias em produção

Configure **no servidor/painel da nuvem** (nunca commite senhas no Git):

| Variável | Exemplo / Descrição |
|---|---|
| `ConnectionStrings__DefaultConnection` | `Server=SEU_SQL_SERVER;Database=EletronicaDigitalOS;User Id=USUARIO;Password=SENHA;Encrypt=True;TrustServerCertificate=False;` |
| `Lgpd__Secret` | Chave secreta aleatória longa (ex.: 32+ caracteres). **Guarde com cuidado**: trocar essa chave impede descriptografar CPFs já salvos! |
| `AllowedHosts` | Seu domínio (ex.: `os.eletronicadigital.com.br`) |
| `APP_DOMAIN` | Usado pelo `docker-compose.yml` / `Caddyfile` (ex.: `os.eletronicadigital.com.br`) |
| `Cors__AllowedOrigins__0` | *(Opcional)* Só preencha se o frontend ficar em um domínio diferente da API |

> **Troque as senhas padrão (`admin123` e `tec123`) imediatamente após publicar!**

---

## Opção A — Servidor VPS com Docker + Caddy (HTTPS Let's Encrypt automático)

1. Aponte um registro DNS **`A`** do seu domínio (ex.: `os.eletronicadigital.com.br`) para o IP público da VPS.
2. Libere as portas **`80`** e **`443`** no firewall da VPS.
3. No servidor, crie um arquivo `.env` na raiz do projeto (não commite esse arquivo):
   ```env
   APP_DOMAIN=os.eletronicadigital.com.br
   SQL_CONNECTION_STRING=Server=SEU_SQL;Database=EletronicaDigitalOS;User Id=USUARIO;Password=SENHA;Encrypt=True;TrustServerCertificate=False;
   LGPD_SECRET=gere-uma-chave-longa-e-aleatoria-aqui
   ```
4. Execute:
   ```bash
   docker compose up -d --build
   ```
5. O **Caddy** emite e renova o certificado **HTTPS** automaticamente. Acesse:
   - Sistema: `https://os.eletronicadigital.com.br`
   - Saúde da API: `https://os.eletronicadigital.com.br/api/health`
   - Link do WhatsApp: gerado automaticamente como `https://os.eletronicadigital.com.br/acompanhar/<token>`!

---

## Opção B — Azure App Service / Railway / Render (sem VPS)

1. Suba este repositório (ou a imagem `Dockerfile`).
2. Crie um **SQL Server gerenciado** (ex.: Azure SQL Database) e rode `backend-dotnet/Database/sqlserver-schema.sql` se quiser criar antes (o `DbInitializer` também cria as tabelas automaticamente).
3. Configure `ConnectionStrings__DefaultConnection` e `Lgpd__Secret` nas variáveis de ambiente da plataforma.
4. Adicione seu domínio personalizado no painel da plataforma — o certificado **HTTPS** é gerado e renovado automaticamente.
5. Ao abrir o painel pelo domínio `https://...`, o botão **Enviar no WhatsApp** já gera links com `https://` válidos para qualquer cliente no 4G/5G!
