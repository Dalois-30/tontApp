namespace ApiTests;

using System.Net;
using Api.Security;
using FluentAssertions;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

/// <summary>
/// Behind the host's Traefik (production): the forwarded headers are trusted from loopback and from the
/// configured proxy address only, so the rate limiter and the audit see the real client IP, and no other
/// sender (another container of the shared docker network included) can spoof it.
/// No container: the forwarded-headers middleware alone, with the API's options.
/// </summary>
public sealed class ProxyInverseTests
{
    private static async Task<HttpContext> Requete(string ipDistante, string? xff, string? proto = null,
        params string[] reseaux)
    {
        var reglages = reseaux.Select((r, i) => new KeyValuePair<string, string?>($"{ProxyInverse.Section}:{i}", r));
        var configuration = new ConfigurationBuilder().AddInMemoryCollection(reglages).Build();
        var options = new ForwardedHeadersOptions();
        ProxyInverse.Configurer(options, ProxyInverse.LireReseaux(configuration));
        var middleware = new ForwardedHeadersMiddleware(_ => Task.CompletedTask, NullLoggerFactory.Instance, Options.Create(options));

        var contexte = new DefaultHttpContext();
        contexte.Connection.RemoteIpAddress = IPAddress.Parse(ipDistante);
        contexte.Request.Scheme = "http";
        if (xff is not null) contexte.Request.Headers["X-Forwarded-For"] = xff;
        if (proto is not null) contexte.Request.Headers["X-Forwarded-Proto"] = proto;
        await middleware.Invoke(contexte);
        return contexte;
    }

    [Fact]
    public async Task Depuis_le_proxy_configure_l_ip_du_client_et_le_schema_sont_ceux_transmis()
    {
        var c = await Requete("172.18.0.4", "41.202.219.10", "https", "172.18.0.4/32");

        c.Connection.RemoteIpAddress.Should().Be(IPAddress.Parse("41.202.219.10"));
        c.Request.Scheme.Should().Be("https");
    }

    [Fact]
    public async Task Un_autre_conteneur_du_reseau_partage_ne_peut_pas_usurper_une_ip()
    {
        var c = await Requete("172.18.0.9", "1.2.3.4", "https", "172.18.0.4/32");

        c.Connection.RemoteIpAddress.Should().Be(IPAddress.Parse("172.18.0.9"));
        c.Request.Scheme.Should().Be("http");
    }

    [Fact]
    public async Task Sans_reglage_les_reseaux_prives_ne_sont_pas_de_confiance()
    {
        var c = await Requete("172.18.0.4", "1.2.3.4");

        c.Connection.RemoteIpAddress.Should().Be(IPAddress.Parse("172.18.0.4"));
    }

    [Theory]
    [InlineData("127.0.0.1")]
    [InlineData("::1")]
    public async Task La_boucle_locale_est_toujours_de_confiance(string boucle)
    {
        var c = await Requete(boucle, "41.202.219.10", "https");

        c.Connection.RemoteIpAddress.Should().Be(IPAddress.Parse("41.202.219.10"));
        c.Request.Scheme.Should().Be("https");
    }

    [Fact]
    public async Task Une_ip_inventee_par_le_client_n_est_pas_retenue_seul_le_dernier_saut_compte()
    {
        // The client sends its own X-Forwarded-For; Traefik appends the address it saw.
        var c = await Requete("172.18.0.4", "1.2.3.4, 41.202.219.10", null, "172.18.0.4/32");

        c.Connection.RemoteIpAddress.Should().Be(IPAddress.Parse("41.202.219.10"));
    }

    [Fact]
    public async Task Un_proxy_ipv6_se_configure_aussi()
    {
        (await Requete("2001:db8::5", "2001:db8:ffff::1", null, "2001:db8::5/128")).Connection.RemoteIpAddress
            .Should().Be(IPAddress.Parse("2001:db8:ffff::1"));
        (await Requete("2001:db8::6", "2001:db8:ffff::1", null, "2001:db8::5/128")).Connection.RemoteIpAddress
            .Should().Be(IPAddress.Parse("2001:db8::6"));
    }

    [Theory]
    [InlineData("172.18.0.4")]
    [InlineData("172.18.0.4/40")]
    [InlineData("pas-une-ip/32")]
    public void Un_reseau_mal_forme_est_une_erreur_claire(string cidr)
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection([new($"{ProxyInverse.Section}:0", cidr)]).Build();

        var lire = () => ProxyInverse.LireReseaux(configuration);

        lire.Should().Throw<InvalidOperationException>().WithMessage($"*{cidr}*CIDR*");
    }
}

/// <summary>
/// Through the real API pipeline (<see cref="Api.Program"/>): a request relayed by a trusted proxy (loopback,
/// always trusted) is seen with the client's address, the key of its own rate-limit partition; a request
/// from an untrusted sender keeps the sender's address whatever it claims.
/// </summary>
[Collection(ApiCollection.Nom)]
public sealed class ProxyInversePipelineTests(ApiFactory api)
{
    private async Task<string> IpVue(string ipDistante, string xff)
    {
        // Endpoint added after the API's own pipeline: it echoes the address the rate limiter partitions on.
        using var usine = api.WithWebHostBuilder(b => b.ConfigureServices(s =>
            s.AddSingleton<IStartupFilter>(new EchoIp())));
        var contexte = await usine.Server.SendAsync(c =>
        {
            c.Request.Method = "GET";
            c.Request.Path = EchoIp.Chemin;
            c.Connection.RemoteIpAddress = IPAddress.Parse(ipDistante);
            c.Request.Headers["X-Forwarded-For"] = xff;
        });
        contexte.Response.StatusCode.Should().Be(200);
        return contexte.Response.Headers[EchoIp.EnTete].ToString();
    }

    [Fact]
    public async Task Le_client_relaye_par_un_proxy_de_confiance_a_sa_propre_ip()
    {
        (await IpVue("127.0.0.1", "41.202.219.10")).Should().Be("41.202.219.10");
        (await IpVue("127.0.0.1", "41.202.219.11")).Should().Be("41.202.219.11");
    }

    [Fact]
    public async Task Un_expediteur_qui_n_est_pas_de_confiance_garde_son_ip()
    {
        (await IpVue("172.18.0.9", "41.202.219.10")).Should().Be("172.18.0.9");
    }

    private sealed class EchoIp : IStartupFilter
    {
        public const string Chemin = "/__essai/ip-vue";
        public const string EnTete = "X-Essai-Ip";

        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next) => app =>
        {
            next(app);
            app.Run(c =>
            {
                if (c.Request.Path != Chemin) { c.Response.StatusCode = 404; return Task.CompletedTask; }
                c.Response.StatusCode = 200;
                c.Response.Headers[EchoIp.EnTete] = c.Connection.RemoteIpAddress?.ToString() ?? "";
                return Task.CompletedTask;
            });
        };
    }
}
