# Persist no raw trace, headers, query strings or payloads. Only this run's hops.
select(.event.request.method == "POST" or .event.request.method == "GET")
| (.event.request.url | split("?")[0] | capture("^https://[^/]+/v1/drill/(?<tag>[0-9]+)/(?<offset>[0-9]+)$")) as $path
| select($path.tag == $tag)
| (.cpuTimeMs // .cpuTime) as $cpu
| if .event.request.method == "GET" then
    select($path.offset == "0" and .outcome == "ok" and ($cpu | type) == "number") | {ready:true}
  else {offset: ($path.offset | tonumber), cpuMs: (if ($cpu | type) == "number" then $cpu else null end),
   ok: (.outcome == "ok")} end
