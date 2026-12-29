# SALAH-QUEUE (Reviewer, #830 27 Dec 01:12): 150 synthetic devices through the queue. Every group of three came once
# (no gaps, none twice), every queued run delivered its three, none reached 9 ms of CPU, and the last delivery was
# within 3 minutes of the messages being queued ($at, the Worker's own clock).
map(select(.queued == true)) as $q
| ($q | map(.offset) | sort) == [range(0; 150; 3)]
  and all($q[]; .ok and .sent == 3 and (.cpuMs | type == "number") and .cpuMs >= 0 and .cpuMs < 9)
  and (($q | map(.last) | max) - $at) <= 180000
