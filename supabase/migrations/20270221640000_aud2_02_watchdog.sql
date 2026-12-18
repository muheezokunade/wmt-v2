-- AUD2-02: private.job_health marks receipts strictly older than max_age late.
-- Share the same deadline across the public alarm, scheduled check and GitHub.
update private.job_expectations set max_age = interval '10 minutes' where job = 'watchdog';
