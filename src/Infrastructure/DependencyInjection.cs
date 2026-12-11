namespace Infrastructure;

using Application.BillingManagement.Services;
using Application.NotificationManagement.Services;
using Application.IdentityManagement.Services;
using Application.PaymentManagement.Services;
using Application.TontineManagement.Services;
using Domain.BillingManagement.Repositories;
using Domain.Common;
using Domain.CreditScoringManagement.Ports;
using Domain.CreditScoringManagement.Repositories;
using Domain.IdentityManagement.Repositories;
using Domain.NotificationManagement.Ports;
using Domain.NotificationManagement.Repositories;
using Domain.PaymentManagement.Ports;
using Domain.PaymentManagement.Repositories;
using Domain.TontineManagement.Repositories;
using Hangfire;
using Hangfire.PostgreSql;
using Infrastructure.Auth;
using Infrastructure.Billing;
using Infrastructure.CreditScoring;
using Infrastructure.Export;
using Infrastructure.Jobs;
using Infrastructure.Payment;
using Infrastructure.Persistence;
using Infrastructure.Persistence.Repositories;
using Infrastructure.Sms;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using StackExchange.Redis;

public static class DependencyInjection
{
    public static IServiceCollection AddInfrastructure(
        this IServiceCollection services,
        IConfiguration configuration,
        IHostEnvironment environment)
    {
        // EF Core - PostgreSQL
        services.AddDbContext<TontineDbContext>(options =>
            options.UseNpgsql(configuration.GetConnectionString("DefaultConnection")));

        services.AddScoped<IUnitOfWork>(sp => sp.GetRequiredService<TontineDbContext>());

        // Repositories
        services.AddScoped<ITontineRepository, TontineRepository>();
        services.AddScoped<IVersementRepository, VersementRepository>();
        services.AddScoped<Domain.ProjectManagement.IProjetRepository, ProjetRepository>();
        services.AddScoped<Domain.Gouvernance.IBureauRepository, BureauRepository>();
        services.AddScoped<IAuditEntryRepository, AuditEntryRepository>();
        services.AddScoped<INotificationRepository, NotificationRepository>();
        services.AddScoped<IUtilisateurRepository, UtilisateurRepository>();
        services.AddScoped<IAbonnementRepository, AbonnementRepository>();
        services.AddScoped<IPlanAbonnementRepository, PlanAbonnementRepository>();

        // Credit scoring
        services.AddScoped<IProfilCreditRepository, ProfilCreditRepository>();
        services.AddScoped<IScoringEngine, RegleMetierScoringEngine>();

        // Billing cache service (Redis-backed)
        services.AddScoped<IBillingCacheService, BillingCacheService>();

        // PDF export service
        services.AddScoped<ITontineExportService, TontineExportService>();

        // Audit trail service
        services.AddScoped<IAuditTrailService, AuditTrailService>();

        // Per-tontine serialisation of the versement / audit chain writers (pg_advisory_xact_lock)
        // Bounded wait for a tontine's lock (VerrouTontine:DelaiAttenteMs, default 10 s), then 503 "réessayez".
        var delaiVerrouMs = configuration.GetValue("VerrouTontine:DelaiAttenteMs", 10_000);
        services.AddScoped<IVerrouTontine>(sp => new VerrouTontinePostgres(sp.GetRequiredService<TontineDbContext>())
        {
            DelaiAttente = TimeSpan.FromMilliseconds(delaiVerrouMs),
        });

        // Notification service (always via Outbox, never direct SMS)
        services.AddScoped<INotificationService, NotificationService>();

        // Hangfire jobs
        services.AddScoped<VerifierChaineAuditJob>();
        services.AddScoped<OutboxProcessor>();
        services.AddScoped<RappelJ3Job>();
        services.AddScoped<RappelJ1Job>();
        services.AddScoped<RecapHebdoJob>();
        services.AddScoped<RecapRetardsBureauJob>();
        services.AddScoped<RappelRenouvellementJ3Job>();
        services.AddScoped<RenouvellementAbonnementJob>();

        // Africa's Talking / Orange Money configuration
        services.Configure<AfricasTalkingOptions>(
            configuration.GetSection(AfricasTalkingOptions.SectionName));

        services.AddHttpClient<IMobileMoneyGateway, OrangeMoneyAdapter>((sp, client) =>
        {
            var options = configuration.GetSection(AfricasTalkingOptions.SectionName)
                .Get<AfricasTalkingOptions>() ?? new AfricasTalkingOptions();

            client.BaseAddress = new Uri(options.BaseUrl);
            client.DefaultRequestHeaders.Add("Accept", "application/json");
            client.DefaultRequestHeaders.Add("apiKey", options.ApiKey);
            client.Timeout = TimeSpan.FromSeconds(options.TimeoutSeconds);
        });

        // Africa's Talking SMS adapter with retry
        services.Configure<AfricasTalkingSmsOptions>(
            configuration.GetSection(AfricasTalkingSmsOptions.SectionName));

        // SMS gateway — fake in Development, real otherwise
        if (environment.IsDevelopment())
        {
            services.AddSingleton<ISmsGateway, FakeSmsGateway>();
        }
        else
        {
            services.AddHttpClient<ISmsGateway, AfricasTalkingSmsAdapter>((sp, client) =>
            {
                var smsOptions = configuration.GetSection(AfricasTalkingSmsOptions.SectionName)
                    .Get<AfricasTalkingSmsOptions>() ?? new AfricasTalkingSmsOptions();

                client.BaseAddress = new Uri(smsOptions.BaseUrl);
                client.DefaultRequestHeaders.Add("Accept", "application/json");
                client.DefaultRequestHeaders.Add("apiKey", smsOptions.ApiKey);
                client.Timeout = TimeSpan.FromSeconds(30);
            });
        }

        // Redis – connection multiplexer (singleton) + distributed cache
        var redisConnectionString = configuration.GetConnectionString("Redis") ?? "localhost:6379";
        services.AddSingleton<IConnectionMultiplexer>(
            ConnectionMultiplexer.Connect(redisConnectionString));

        services.AddStackExchangeRedisCache(options =>
        {
            options.Configuration = redisConnectionString;
            options.InstanceName = "TontinesApp:";
        });

        // Auth services
        services.AddScoped<IPasswordHasher, PasswordHasher>();
        services.AddScoped<IJwtService, JwtService>();
        services.AddScoped<IRefreshTokenService, RefreshTokenService>();
        services.AddScoped<ILoginAttemptService, LoginAttemptService>();
        services.AddSingleton<IAccessTokenBlacklistService, AccessTokenBlacklistService>();
        services.AddScoped<IEtatSessionService, EtatSessionService>();
        services.AddSingleton<IOtpService, OtpService>();

        // First administrator from the configuration (Amorcage:*), once, at startup.
        services.AddScoped<AmorcageAdmin>();
        services.AddHostedService<AmorcageAdminHostedService>();

        // Hangfire background jobs
        services.AddHangfire(config => config
            .SetDataCompatibilityLevel(CompatibilityLevel.Version_180)
            .UseSimpleAssemblyNameTypeSerializer()
            .UseRecommendedSerializerSettings()
            .UsePostgreSqlStorage(opts =>
                opts.UseNpgsqlConnection(configuration.GetConnectionString("HangfireConnection"))));

        services.AddHangfireServer();

        return services;
    }
}
