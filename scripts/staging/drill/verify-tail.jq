# One sample per group of four, including service-binding invocations.
# Comparing sorted offsets rejects gaps, duplicates and unexpected hops.
(map(.offset) | sort) == [range(0; $total; 4)] and
all(.[]; .ok and (.cpuMs | type == "number") and .cpuMs >= 0 and .cpuMs < 10)
