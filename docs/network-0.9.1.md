# Network and application registration checks in 0.9.1

## Decision

Keep active probes out of the standard investigation, startup and preflight. In a live case, use **Network diagnostics** to inspect local settings first. The application requests a separate confirmation for each active destination. Cancelling the prompt sends no check. Test only a destination you are authorized to contact.

| Check | Action and bounds | Interpretation |
| --- | --- | --- |
| `network.config` | Read local adapter status, link speed, IP configuration, configured gateways, DNS settings and connectivity profiles. | Compare the intended adapter and VPN. Configuration identifies possible routes. The actual route can depend on the destination. |
| `network.ping` | Match the supplied IPv4 literal against [gateway addresses](https://learn.microsoft.com/en-us/dotnet/api/system.net.networkinformation.ipinterfaceproperties.gatewayaddresses?view=net-10.0) on an active non-loopback adapter immediately before sending one [ICMP echo](https://learn.microsoft.com/en-us/dotnet/api/system.net.networkinformation.ping.sendpingasync?view=net-10.0). The reply window is two seconds. | A reply from that address supports reachability during the test. The gateway might filter ICMP while forwarding other traffic. A stale selection sends no echo. |
| `network.dns` | Use the [Windows resolver through .NET](https://learn.microsoft.com/en-us/dotnet/api/system.net.dns.gethostaddressesasync?view=net-10.0) for one fully qualified ASCII name. Append the root dot and retain at most eight distinct IPv4 answers. | Windows may use cached answers or the hosts file. Verify the expected addresses. No service connection is made. A missing IPv4 record can be normal for an IPv6-only service. |
| `network.tcp` | Use one IPv4 literal or resolve one name as above. Select the first eligible retained address and call [ConnectAsync](https://learn.microsoft.com/en-us/dotnet/api/system.net.sockets.tcpclient.connectasync?view=net-10.0) once with that address and one integer port, then dispose the socket. | A refusal, an unreachable endpoint and a name-resolution failure are different observations. A connection establishes TCP acceptance only. Compare a possible service issue with application logs, firewall policy and route information. |

The operation records the attempted stage, elapsed time, available addresses, selected IP, Windows status code when supplied, and an echo round trip when measured. A refusal is an observation. Access denial, missing providers and timeouts leave the diagnosis inconclusive. If the resolution stage succeeded before a TCP timeout, the returned addresses remain available as partial evidence. The result can reflect conditions different from those at the incident.

### Boundaries

- The trusted main process validates the selected case, operation, input and device. The active-network runner permits one in-flight operation and at least three seconds between starts across all network checks in that process. It never enqueues a target.
- The self-contained .NET 10 collector accepts `--network-check` or `--app-registration` with exactly one protocol 1 JSON request on closed standard input, up to 1,024 bytes. It validates field names, duplicates, target and port again. No script engine, remote command, shell interpolation, credentials, redirects, payload transmission or destination lists are used.
- IPv4 literals must be canonical dotted decimal. The first octet must be 1–223 and the last cannot be 255. The latter is a conservative filter that can exclude legitimate addresses. Hostnames require two or more ASCII labels, a final label beginning with a letter and no trailing dot. URLs, paths, wildcard names, multicast `.local` names, `.localhost`, subnets, ranges, noncanonical numeric forms and IPv6 are outside this contract. Ports are integers from 1 through 65535.
- The helper has a six-second network cancellation budget. The Node runner supplies a ten-second process timeout and abort signal, bounds output to 32 KiB and checks the projected result against 16 KiB. Confirmation and the separate device/version check precede this budget. Cancellation cannot retract traffic already sent. Windows can perform its own packet retransmission or resolver queries.
- Configured DNS server addresses are visible. Direct queries against each resolver, resolver-to-resolver comparison, full routing-table collection and traceroute were considered and deferred. Directly selecting resolvers could bypass system resolver policy, send the name to multiple servers or give misleading results on a VPN. Local gateway configuration and the Windows resolver are the supported evidence here.
- Windows, the resolver and the destination may record the request. Hostnames, addresses and results can appear in the local case and its detailed export. The operational logger receives the check ID, outcome class, timing and failure codes without the destination or returned data. A user with local execution rights can invoke the helper directly outside the desktop's confirmation and rate controls.

## Application registration lookup

`app.registration` takes an executable basename from a selected application finding. It requires a plain ASCII name ending in `.exe`, up to 120 characters. It examines machine-wide uninstall registrations in Registry64 followed by Registry32. Each view examines at most 512 subkeys in registry enumeration order. The helper compares the exact filename of `DisplayIcon` case-insensitively after removing an optional icon resource number and surrounding quotes. It never expands variables, resolves paths, opens files or invokes uninstall commands.

At most eight matches are retained. Only display name, published version and publisher are returned per match, each clipped to 160 characters. Control characters and common path-like values are withheld. View counts, saturation and typed errors preserve coverage. The registry scan checks its seven-second budget between keys and the same ten-second process guard applies. A missing, changing or denied source can leave the comparison incomplete. A match cannot verify which binary ran. User-only installations, missing icons, different launcher names and stale registrations can explain missing or conflicting information.

## Verification

This development run used a Windows x64 self-contained Release publish and the following checks.

- `node --test test/network-checks.test.mjs` passed nine offline tests. Synthetic answers exercise DNS failure, refusal, timeout, denied access, cancellation, stale gateway, malformed input and mismatched output. They require no remote host.
- `.tools/net091/EventTrail.Collector.exe --self-test` passed 15 groups, including network request parsing and icon matching fixtures.
- `node scripts/check-network.mjs .tools/net091` passed against the published collector. The test explicitly binds one temporary IPv4 loopback listener. It observed one connection, zero application bytes and five malformed inputs rejected by the collector. The two registry views reported complete coverage with no matches for a synthetic nonexistent filename. Supply the unpacked installer’s collector directory to repeat the check on a packaged build.

Still needed in an isolated Windows VM with an approved test network are live DNS success and negative answers, gateway echoes and filtering, TCP refusal and unreachable routes, policy denial, cancellation during a pending system network call, and known registration matches in both registry views under a standard user. No public resolver, gateway or remote endpoint was contacted by the development smoke.
