# `minimal-macho-executable`

A genuinely valid, signable Mach-O 64-bit x86_64 executable (`MH_EXECUTE`), used by
`fixture-base-ipa.ts` as the base's `Payload/Base.app/Base` executable. Confirmed — by
actually running real `rcodesign sign` + `rcodesign verify` against it, not assumed —
to be real enough for both to succeed: `no problems detected!`.

A trivial 4-byte Mach-O magic-number stub (what this fixture used before) is enough for
every non-signing pipeline step (extract, identity, icons, config, entitlements,
provisioningProfile, archive), but real `rcodesign sign` rejects it outright: `Error:
binary parsing error: Malformed entity: bytes size is smaller than a Mach-o header`.
This file closes that gap — Фаза 6's real end-to-end repack test
(`repack.integration.spec.ts`) and `bench/repack.bench.ts` both need a target rcodesign
can genuinely sign, not just a byte sequence other code treats as opaque.

## How it was built (reproducible, no macOS/Xcode needed)

A plain Go program cross-compiles to a real Mach-O without needing Apple's SDK at all —
Go's own linker emits the Mach-O container directly:

```sh
mkdir mocho-gen && cd mocho-gen
cat > main.go <<'EOF'
package main
func main() {}
EOF
cat > go.mod <<'EOF'
module mocho-gen
go 1.22
EOF
CGO_ENABLED=0 GOOS=darwin GOARCH=amd64 go build -ldflags='-s -w' -o Base main.go
```

`CGO_ENABLED=0` matters — it keeps the binary statically linked with no dynamic library
dependencies, so rcodesign never needs to resolve anything outside the file itself.
`-ldflags='-s -w'` strips debug info/symbol tables to shrink the binary (~1.2MB instead
of several MB) — not required for signing to work, just smaller to commit.

Verified against a real rcodesign binary (`apple-codesign` 0.29.0,
`x86_64-unknown-linux-musl` — see `.github/actions/install-rcodesign`) in a Linux
environment (this binary runs on both musl and glibc hosts, confirmed via `file`:
static-pie linked, no dynamic dependencies):

```sh
rcodesign generate-self-signed-certificate --person-name test --pem-filename test
openssl pkcs12 -export -legacy -out test.p12 -inkey test.key -in test.crt -passout pass:x
rcodesign sign --p12-file test.p12 --p12-password x --entitlements-xml-file entitlements.plist --timestamp-url none Base
rcodesign verify Base   # "no problems detected!"
```

If this ever needs regenerating (a newer rcodesign version rejects it, or a smaller
fixture becomes worth the effort of hand-constructing a minimal Mach-O byte-for-byte),
re-run the two blocks above and re-verify the same way before committing a replacement.
