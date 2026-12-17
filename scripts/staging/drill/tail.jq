# Never persist raw traces. Even an incoming drain request carries a private header.
select(.event.request.method == "POST" and (.event.request.url | endswith("/v1/drain")))
| (.cpuTimeMs // .cpuTime) as $cpu
| {timestamp: (.eventTimestamp | numbers), cpuMs: (if ($cpu | type) == "number" then $cpu else null end),
   ok: (.outcome == "ok")}
