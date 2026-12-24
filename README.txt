Encrypted to ops/oneoff-recipient.pem (the Reviewer's certificate). To read:
openssl cms -decrypt -inform PEM -in wmt-ai-report.md.gz.cms.pem -inkey <key> | gunzip > report.md
