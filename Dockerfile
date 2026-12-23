# Etapa 1: Build do frontend React (Vite)
FROM node:22-alpine AS frontend-build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

# Etapa 2: Build e publish da API ASP.NET Core (.NET 10)
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS backend-build
WORKDIR /src
COPY backend-dotnet/EletronicaDigital.Api.csproj backend-dotnet/
RUN dotnet restore backend-dotnet/EletronicaDigital.Api.csproj
COPY backend-dotnet ./backend-dotnet
RUN dotnet publish backend-dotnet/EletronicaDigital.Api.csproj -c Release -o /app/publish --no-restore

# Etapa 3: Imagem final de produção (frontend + API juntos)
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS final
WORKDIR /app
COPY --from=backend-build /app/publish ./
COPY --from=frontend-build /src/dist ./wwwroot

ENV ASPNETCORE_ENVIRONMENT=Production
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080

ENTRYPOINT ["dotnet", "EletronicaDigital.Api.dll"]
