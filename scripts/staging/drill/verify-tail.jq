# One sample per group of three, including service-binding invocations.
# Comparing sorted offsets rejects gaps, duplicates and unexpected hops.
map(select(. != {ready:true})) |
(map(.offset) | sort) == [range(0; $total; 3)] and
all(.[]; .ok and (.cpuMs | type == "number") and .cpuMs >= 0 and .cpuMs < 10)
