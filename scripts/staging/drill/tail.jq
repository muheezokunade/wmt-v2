# Persist no raw trace, headers, query strings or payloads. Only this run's hops.
# SALAH-QUEUE: a queued run of this drill logs one line of numbers ({drill, offset, sent, first, last}); only those
# numbers, its CPU and outcome are kept.
if (.event.queue? // null) != null then
  ([.logs[]?.message[]? | strings | (fromjson? // null) | select(type == "object" and .drill == $tag)] | first) as $d
  | select($d != null)
  | (.cpuTimeMs // .cpuTime) as $cpu
  | {queued: true, offset: $d.offset, sent: $d.sent, first: $d.first, last: $d.last,
     cpuMs: (if ($cpu | type) == "number" then $cpu else null end), ok: (.outcome == "ok")}
else
  select(.event.request.method == "POST" or .event.request.method == "GET")
  | (.event.request.url | split("?")[0] | capture("^https://[^/]+/v1/drill/(?<tag>[0-9]+)/(?<offset>[0-9]+)$")) as $path
  | select($path.tag == $tag)
  | (.cpuTimeMs // .cpuTime) as $cpu
  | if .event.request.method == "GET" then
      select($path.offset == "0" and .outcome == "ok" and ($cpu | type) == "number") | {ready:true}
    else {offset: ($path.offset | tonumber), cpuMs: (if ($cpu | type) == "number" then $cpu else null end),
     ok: (.outcome == "ok")} end
end
