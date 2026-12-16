| State | Width | Look | Result |
| --- | --- | --- | --- |
| Fajr passes while the app is open | 390 | dusk to dawn | ❌ expect(locator).toHaveAttribute(expected) failed  Locator:  locator('html') Expected: "dawn" Received: "dusk" Timeout:  3000ms |
| Fajr passes while the app is open, Reduce motion | 390 | dusk to dawn | ✅ |
| Maghrib passes while the app is open | 390 | dawn to dusk | ✅ |
| Maghrib passes while the app is open, Reduce motion | 390 | dawn to dusk | ✅ |
| first frame of a reload at 05:59, no saved times | 390 | dusk | ✅ |
| first frame of a reload at 06:01, no saved times | 390 | dawn | ✅ |
| first frame of a reload at 05:33, Fajr saved as 05:34 | 390 | dusk | ✅ |
| first frame of a reload at 05:34, Fajr saved as 05:34 | 390 | dawn | ✅ |
| Fajr passes while the app is open | 1440 | dusk to dawn | ✅ |
| Fajr passes while the app is open, Reduce motion | 1440 | dusk to dawn | ✅ |
| Maghrib passes while the app is open | 1440 | dawn to dusk | ✅ |
| Maghrib passes while the app is open, Reduce motion | 1440 | dawn to dusk | ✅ |
| first frame of a reload at 05:59, no saved times | 1440 | dusk | ✅ |
| first frame of a reload at 06:01, no saved times | 1440 | dawn | ✅ |
| first frame of a reload at 05:33, Fajr saved as 05:34 | 1440 | dusk | ✅ |
| first frame of a reload at 05:34, Fajr saved as 05:34 | 1440 | dawn | ✅ |
