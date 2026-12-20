# Air4Thai chain completion

`air4thai-intermediates.pem` contains public certificates downloaded over verified HTTPS from the [Let's Encrypt Chains of Trust](https://letsencrypt.org/certificates/) page on 2026-12-20:

- [YR1 intermediate](https://letsencrypt.org/certs/gen-y/int-yr1.pem)
- [Root YR cross-signed by ISRG Root X1](https://letsencrypt.org/certs/gen-y/root-yr-by-x1.pem)

Air4Thai's current certificate is issued by YR1. The server does not provide the complete path required by the Ubuntu/Python trust store. `sync_air4thai.tls_context()` supplies these missing chain certificates only in the Air4Thai fetch context. Hostname and certificate verification remain enabled; partial-chain trust is explicitly disabled. The chain must terminate at a root already trusted by the OS/maintained certifi bundle (ISRG Root X1). The self-signed Root YR is not added as a new trust anchor, and system trust settings are not modified.

The fix was verified using a certifi-only context, without the Windows root store, against the live HTTPS endpoint. Refresh this public chain from the issuer if Air4Thai changes its issuing hierarchy. No private key is included.
