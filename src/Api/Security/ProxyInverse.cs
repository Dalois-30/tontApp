using System.Net;
using Microsoft.AspNetCore.HttpOverrides;

namespace Api.Security;

/// <summary>
/// The API behind the host's reverse proxy (Traefik, production): the forwarded headers
/// (<c>X-Forwarded-For</c>, <c>X-Forwarded-Proto</c>) are accepted only from loopback and from the networks
/// listed in <c>Proxy:ReseauxDeConfiance</c> (CIDR list; in production the host Traefik's own address,
/// <c>Proxy__ReseauxDeConfiance__0=&lt;ip&gt;/32</c>, written by deploiement/prod.sh). Any other sender, including
/// other containers on the shared docker network, keeps its own address: the rate limiter and the audit see
/// the real client IP, and nobody else can spoof it.
/// </summary>
public static class ProxyInverse
{
    public const string Section = "Proxy:ReseauxDeConfiance";

    /// <summary>The configured trusted networks; throws a clear error on a malformed entry (checked at startup).</summary>
    public static IReadOnlyList<System.Net.IPNetwork> LireReseaux(IConfiguration configuration)
    {
        var reseaux = new List<System.Net.IPNetwork>();
        foreach (var cidr in configuration.GetSection(Section).Get<string[]>() ?? [])
        {
            if (!System.Net.IPNetwork.TryParse(cidr?.Trim() ?? "", out var reseau))
                throw new InvalidOperationException(
                    $"{Section} : « {cidr} » n'est pas un réseau CIDR valide (exemple : 172.18.0.3/32).");
            reseaux.Add(reseau);
        }
        return reseaux;
    }

    public static void Configurer(ForwardedHeadersOptions options, IEnumerable<System.Net.IPNetwork> reseaux)
    {
        options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
        // One hop: the host's Traefik. Its X-Forwarded-For entry is the address it received the request from.
        options.ForwardLimit = 1;
        options.KnownIPNetworks.Clear();
        options.KnownProxies.Clear();
        options.KnownProxies.Add(IPAddress.Loopback);
        options.KnownProxies.Add(IPAddress.IPv6Loopback);
        foreach (var reseau in reseaux)
            options.KnownIPNetworks.Add(reseau);
    }
}
