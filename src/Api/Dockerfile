# API image (production: linux/arm64, built by .github/workflows/deployer.yml).
#
# The SDK stage runs on the build machine's own architecture ($BUILDPLATFORM) and cross-compiles for
# the target ($TARGETARCH): no .NET under emulation. The runtime is glibc-based (Ubuntu), not Alpine:
# QuestPDF ships no native library for linux-musl-arm64.

# ── Stage 1: Build ─────────────────────────────────────────────
FROM --platform=$BUILDPLATFORM mcr.microsoft.com/dotnet/sdk:10.0 AS build
ARG BUILD_CONFIGURATION=Release
ARG TARGETARCH
WORKDIR /src

# Copy project files first for layer caching on restore
COPY ["src/Domain/Domain.csproj", "src/Domain/"]
COPY ["src/Application/Application.csproj", "src/Application/"]
COPY ["src/Infrastructure/Infrastructure.csproj", "src/Infrastructure/"]
COPY ["src/Api/Api.csproj", "src/Api/"]
RUN dotnet restore "src/Api/Api.csproj" -a "$TARGETARCH"

# Copy everything and publish
COPY . .
WORKDIR "/src/src/Api"
RUN dotnet publish "Api.csproj" \
    -c $BUILD_CONFIGURATION \
    -a "$TARGETARCH" \
    --self-contained false \
    -o /app/publish \
    --no-restore \
    /p:UseAppHost=false

# ── Stage 2: Runtime ──────────────────────────────────────────
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS final

# curl for the healthcheck, libgssapi-krb5-2 for Npgsql (Kerberos probe)
RUN apt-get update \
    && apt-get install -y --no-install-recommends curl libgssapi-krb5-2 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /app/publish .

# Non-root user provided by the .NET images
USER $APP_UID

ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=5 \
    CMD curl -fsS http://localhost:8080/health || exit 1

ENTRYPOINT ["dotnet", "Api.dll"]
