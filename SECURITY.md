# Security policy

If you find a security problem in Michiamp, please **do not open a public issue**.
Report it privately through GitHub: **Security → Report a vulnerability** in this repository.

Please include the Michiamp version, your Windows version and steps to reproduce.
You will get an answer as soon as possible, and a fix will be released before the details are made public.

Official downloads only come from https://github.com/bergoblin/michiamp/releases.
Always check the SHA-256 published with each release.

Updates installed from the app are signed (ECDSA P-256). Michiamp only runs an installer whose signature and SHA-256 match a public key in `src/UpdateKey.cs`; the private keys are not on GitHub.
